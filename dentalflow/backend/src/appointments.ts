import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable,
  NotFoundException, Param, ParseIntPipe, Patch, Post, Query,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  allSlots, AuthUser, CLINIC, CurrentUser, fromMin, isValidDate, nowTimeStr, Roles, toMin,
  todayStr, weekday,
} from './common';
import { Appointment, ApptStatus, Branch, DeletionRequest, MailLog, Patient, Service, User } from './entities';
import { NotifyService } from './reminders/notify.service';
import { RiskService } from './risk/risk.service';

const ACTIVE: ApptStatus[] = ['booked', 'confirmed'];

@Injectable()
export class AppointmentsService {
  constructor(
    @InjectRepository(Appointment) private repo: Repository<Appointment>,
    @InjectRepository(Patient) private patients: Repository<Patient>,
    @InjectRepository(User) private users: Repository<User>,
    @InjectRepository(Service) private services: Repository<Service>,
    @InjectRepository(Branch) private branches: Repository<Branch>,
    @InjectRepository(DeletionRequest) private deletions: Repository<DeletionRequest>,
    @InjectRepository(MailLog) private mailLogs: Repository<MailLog>,
    private notify: NotifyService,
    private risk: RiskService,
  ) {}

  /** Score the appointment and email the patient. A mail problem never fails the booking. */
  private async afterBooked(a: Appointment, updated = false) {
    try { await this.risk.refresh(a); await this.notify.confirmation(a, updated); }
    catch { /* logged by MailService */ }
  }

  // ---------- reference data ----------
  listBranches() { return this.branches.find(); }
  listServices() { return this.services.find(); }
  listDentists(branchId?: number) {
    return this.users.find({ where: { role: 'dentist', ...(branchId ? { branchId } : {}) } })
      .then((us) => us.map((u) => ({ id: u.id, name: `Dr. ${u.firstName} ${u.lastName}`, branchId: u.branchId })));
  }

  // ---------- slots ----------
  private slotKey(dentistId: number, date: string, time: string) { return `${dentistId}|${date}|${time}`; }

  async slots(dentistId: number, date: string) {
    if (!isValidDate(date)) throw new BadRequestException('Invalid date');
    if (CLINIC.closedWeekdays.includes(weekday(date))) return { date, closed: true, slots: [] };
    const taken = await this.repo.find({ where: { dentistId, date, status: In(ACTIVE) } });
    const takenTimes = new Set(taken.map((a) => a.startTime));
    const today = todayStr();
    const slots = allSlots().map((time) => {
      const past = date < today || (date === today && time <= nowTimeStr());
      return { time, available: !takenTimes.has(time) && !past };
    });
    return { date, closed: false, slots };
  }

  private async assertSlotBookable(dentistId: number, date: string, time: string, ignoreId?: number) {
    if (!isValidDate(date)) throw new BadRequestException('Please select a valid date');
    if (!allSlots().includes(time)) throw new BadRequestException('Please select a valid time slot');
    if (CLINIC.closedWeekdays.includes(weekday(date))) throw new BadRequestException('The clinic is closed on that day');
    if (date < todayStr() || (date === todayStr() && time <= nowTimeStr())) {
      throw new BadRequestException('That time has already passed');
    }
    const clash = await this.repo.findOne({ where: { dentistId, date, startTime: time, status: In(ACTIVE) } });
    if (clash && clash.id !== ignoreId) throw new ConflictException('That slot is no longer available. Please choose another.'); // TC-004
  }

  // ---------- create ----------
  async book(
    actor: AuthUser,
    dto: { patientId?: number; dentistId: number; serviceId: number; date: string; startTime: string; notes?: string },
  ) {
    if (!dto.serviceId) throw new BadRequestException('Please select a dental service');
    if (!dto.dentistId) throw new BadRequestException('Please select a dentist');
    let patientId = dto.patientId;
    if (actor.role === 'patient') {
      const me = await this.patients.findOne({ where: { userId: actor.id } });
      if (!me) throw new NotFoundException('No patient profile linked to this account');
      patientId = me.id;
    }
    if (!patientId) throw new BadRequestException('Please select a patient');
    const patient = await this.patients.findOne({ where: { id: patientId } });
    if (!patient) throw new NotFoundException('Patient not found');
    const dentist = await this.users.findOne({ where: { id: dto.dentistId, role: 'dentist' } });
    if (!dentist) throw new NotFoundException('Dentist not found');
    const service = await this.services.findOne({ where: { id: dto.serviceId } });
    if (!service) throw new BadRequestException('Please select a dental service');

    await this.assertSlotBookable(dentist.id, dto.date, dto.startTime);
    const end = fromMin(toMin(dto.startTime) + CLINIC.slotMinutes);
    const count = await this.repo.count({ where: { date: dto.date } });
    const appt = this.repo.create({
      reference: `APT-${dto.date.replace(/-/g, '')}-${String(count + 1).padStart(4, '0')}-${Math.floor(Math.random() * 900 + 100)}`,
      patientId, dentistId: dentist.id, serviceId: service.id, branchId: dentist.branchId,
      date: dto.date, startTime: dto.startTime, endTime: end, status: 'booked',
      slotKey: this.slotKey(dentist.id, dto.date, dto.startTime),
      notes: dto.notes, createdByUserId: actor.id,
    });
    try {
      const saved = await this.repo.save(appt);
      await this.afterBooked(saved);
      return this.enrichOne(saved.id);
    } catch (e: any) {
      if (/unique|duplicate/i.test(String(e?.message))) {
        throw new ConflictException('That slot is no longer available. Please choose another.');
      }
      throw e;
    }
  }

  // ---------- read ----------
  private async enrich(list: Appointment[]) {
    if (!list.length) return [];
    const pIds = [...new Set(list.map((a) => a.patientId))];
    const uIds = [...new Set(list.map((a) => a.dentistId))];
    const sIds = [...new Set(list.map((a) => a.serviceId))];
    const [ps, us, ss] = await Promise.all([
      this.patients.find({ where: { id: In(pIds) } }),
      this.users.find({ where: { id: In(uIds) } }),
      this.services.find({ where: { id: In(sIds) } }),
    ]);
    const pm = new Map(ps.map((p) => [p.id, p]));
    const um = new Map(us.map((u) => [u.id, u]));
    const sm = new Map(ss.map((s) => [s.id, s]));
    return list.map((a) => {
      const p = pm.get(a.patientId);
      const d = um.get(a.dentistId);
      return {
        ...a,
        patientName: p ? `${p.firstName} ${p.lastName}` : 'Unknown',
        patientNo: p?.patientNo,
        patientPhone: p?.phone,
        dentistName: d ? `Dr. ${d.firstName} ${d.lastName}` : 'Unknown',
        serviceName: sm.get(a.serviceId)?.name,
        noContactInfo: !!p && !p.phone && !p.email, // PB-03 "No Contact Info" flag
      };
    });
  }

  async enrichOne(id: number) {
    const a = await this.repo.findOne({ where: { id } });
    if (!a) throw new NotFoundException('Appointment not found');
    return (await this.enrich([a]))[0];
  }

  async mine(userId: number) {
    const p = await this.patients.findOne({ where: { userId } });
    if (!p) return [];
    const list = await this.repo.find({ where: { patientId: p.id }, order: { date: 'DESC', startTime: 'DESC' } });
    return this.enrich(list);
  }

  async list(actor: AuthUser, q: { date?: string; from?: string; to?: string; status?: string; branchId?: string; dentistId?: string; patientId?: string }) {
    const qb = this.repo.createQueryBuilder('a');
    if (q.date) qb.andWhere('a.date = :date', { date: q.date });
    if (q.from) qb.andWhere('a.date >= :from', { from: q.from });
    if (q.to) qb.andWhere('a.date <= :to', { to: q.to });
    if (q.status) qb.andWhere('a.status = :status', { status: q.status });
    if (q.branchId) qb.andWhere('a.branchId = :branchId', { branchId: Number(q.branchId) });
    if (q.patientId) qb.andWhere('a.patientId = :patientId', { patientId: Number(q.patientId) });
    if (actor.role === 'dentist') qb.andWhere('a.dentistId = :me', { me: actor.id });
    else if (q.dentistId) qb.andWhere('a.dentistId = :dentistId', { dentistId: Number(q.dentistId) });
    qb.orderBy('a.date', 'ASC').addOrderBy('a.startTime', 'ASC'); // time-ordered (UC-09)
    return this.enrich(await qb.getMany());
  }

  // ---------- change ----------
  private async load(actor: AuthUser, id: number) {
    const a = await this.repo.findOne({ where: { id } });
    if (!a) throw new NotFoundException('The appointment cannot be found');
    if (actor.role === 'patient') {
      const me = await this.patients.findOne({ where: { userId: actor.id } });
      if (!me || me.id !== a.patientId) throw new ForbiddenException('You can only manage your own appointments.');
    }
    return a;
  }

  async cancel(actor: AuthUser, id: number) {
    const a = await this.load(actor, id);
    if (a.status === 'cancelled') return this.enrichOne(a.id);
    if (!ACTIVE.includes(a.status)) throw new BadRequestException(`A ${a.status} appointment cannot be cancelled`);
    a.status = 'cancelled';
    a.slotKey = null; // frees the slot immediately (REQ-05)
    a.cancelledAt = new Date().toISOString();
    await this.repo.save(a);
    try { await this.notify.slotOpen(a); } catch { /* logged by MailService */ } // REQ-07
    return this.enrichOne(a.id);
  }

  async reschedule(actor: AuthUser, id: number, dto: { date: string; startTime: string; dentistId?: number }) {
    const a = await this.load(actor, id);
    const dentistId = dto.dentistId || a.dentistId;
    if (a.status === 'cancelled' && actor.role === 'patient') {
      throw new BadRequestException('Cancelled appointments can only be restored by the clinic');
    }
    if (!['booked', 'confirmed', 'cancelled'].includes(a.status)) {
      throw new BadRequestException(`A ${a.status} appointment cannot be rescheduled`);
    }
    await this.assertSlotBookable(dentistId, dto.date, dto.startTime, a.id);
    const dentist = await this.users.findOne({ where: { id: dentistId, role: 'dentist' } });
    if (!dentist) throw new NotFoundException('Dentist not found');
    a.dentistId = dentistId;
    a.branchId = dentist.branchId;
    a.date = dto.date;
    a.startTime = dto.startTime;
    a.endTime = fromMin(toMin(dto.startTime) + CLINIC.slotMinutes);
    a.status = 'booked';
    a.cancelledAt = null;
    a.slotKey = this.slotKey(dentistId, dto.date, dto.startTime);
    a.reminder24SentAt = null; a.reminder48SentAt = null; // new time: reminders start over
    try { await this.repo.save(a); } catch (e: any) {
      if (/unique|duplicate/i.test(String(e?.message))) throw new ConflictException('That slot is no longer available. Please choose another.');
      throw e;
    }
    await this.afterBooked(a, true);
    return this.enrichOne(a.id);
  }

  /** The patient confirms they will attend (the reply to a reminder). */
  async confirm(actor: AuthUser, id: number) {
    const a = await this.load(actor, id);
    if (a.status === 'confirmed') return this.enrichOne(a.id);
    if (a.status !== 'booked') throw new BadRequestException(`A ${a.status} appointment cannot be confirmed`);
    a.status = 'confirmed';
    await this.repo.save(a);
    return this.enrichOne(a.id);
  }

  async setStatus(id: number, status: ApptStatus) {
    const a = await this.repo.findOne({ where: { id } });
    if (!a) throw new NotFoundException('The appointment cannot be found');
    if (!['confirmed', 'completed', 'no_show', 'booked'].includes(status)) {
      throw new BadRequestException('Unsupported status (use cancel/reschedule for those)');
    }
    if (a.status === 'cancelled') throw new BadRequestException('Restore or reschedule the cancelled appointment first');
    a.status = status;
    // a no-show frees the slot record for history but keeps the time consumed; keep slotKey
    await this.repo.save(a);
    return this.enrichOne(a.id);
  }

  // ---------- open slots / reassignment (UC-03 manage cancelled) ----------
  async openSlots(q: { date?: string; branchId?: string }) {
    const from = q.date || todayStr();
    const qb = this.repo.createQueryBuilder('a').where("a.status = 'cancelled'").andWhere('a.date >= :from', { from });
    if (q.date) qb.andWhere('a.date = :from', { from });
    if (q.branchId) qb.andWhere('a.branchId = :b', { b: Number(q.branchId) });
    const cancelled = await qb.orderBy('a.date', 'ASC').addOrderBy('a.startTime', 'ASC').getMany();
    const out: any[] = [];
    const seen = new Set<string>();
    const rows = await this.enrich(cancelled);
    for (const a of rows) {
      const key = this.slotKey(a.dentistId, a.date, a.startTime);
      if (seen.has(key)) continue;
      const taken = await this.repo.findOne({ where: { dentistId: a.dentistId, date: a.date, startTime: a.startTime, status: In(ACTIVE) } });
      const past = a.date < todayStr() || (a.date === todayStr() && a.startTime <= nowTimeStr());
      if (taken || past) continue;
      seen.add(key);
      out.push(a);
    }
    return out;
  }

  /** Assign a freed slot to another patient (REQ-06). The cancelled record stays in the cancelled log. */
  async reassign(actor: AuthUser, cancelledId: number, patientId: number) {
    const old = await this.repo.findOne({ where: { id: cancelledId } });
    if (!old || old.status !== 'cancelled') throw new NotFoundException('That cancelled appointment cannot be found');
    return this.book(actor, {
      patientId, dentistId: old.dentistId, serviceId: old.serviceId, date: old.date, startTime: old.startTime,
    });
  }

  // ---------- secretary dashboard ----------
  async dashboard(branchId?: number) {
    const today = todayStr();
    const base = this.repo.createQueryBuilder('a').where('a.date = :today', { today });
    if (branchId) base.andWhere('a.branchId = :b', { b: branchId });
    const todays = await this.enrich(await base.orderBy('a.startTime', 'ASC').getMany());
    const active = todays.filter((a) => ACTIVE.includes(a.status));
    const upcomingAll = await this.repo.createQueryBuilder('a')
      .where('a.date >= :today', { today }).andWhere("a.status IN ('booked','confirmed')").getMany();
    const upcoming = await this.enrich(upcomingAll);
    const since = new Date(Date.now() - 24 * 3600_000);
    return {
      highRisk: upcoming.filter((a) => a.riskLevel === 'high'), // REQ-09 / REQ-31
      // reminder sent but the patient has not confirmed yet (REQ-13)
      awaitingResponse: upcoming.filter((a) => a.status === 'booked' && a.reminder24SentAt),
      mailFailedLast24h: await this.mailLogs.createQueryBuilder('m').where("m.status = 'failed'").andWhere('m.createdAt >= :since', { since }).getCount(),
      today,
      todayTotal: active.length,
      todayCancelled: todays.filter((a) => a.status === 'cancelled').length,
      next: active.filter((a) => a.startTime >= nowTimeStr()).slice(0, 5),
      noContactInfo: upcoming.filter((a) => a.noContactInfo), // follow-up list (PB-03)
      openSlots: (await this.openSlots({ branchId: branchId ? String(branchId) : undefined })).slice(0, 10),
      pendingDeletionRequests: await this.deletions.count({ where: { status: 'pending' } }),
    };
  }
}

/** The no-show score is for the clinic only: patients never see it. */
function hideRisk<T>(u: AuthUser, r: T): T {
  if (u.role !== 'patient') return r;
  const strip = (a: any) => { const { riskScore, riskLevel, reminder24SentAt, reminder48SentAt, ...rest } = a; return rest; };
  return (Array.isArray(r) ? r.map(strip) : strip(r)) as any;
}

@Controller()
export class AppointmentsController {
  constructor(private svc: AppointmentsService) {}

  // reference data
  @Get('branches') branches() { return this.svc.listBranches(); }
  @Get('services') services() { return this.svc.listServices(); }
  @Get('dentists') dentists(@Query('branchId') b?: string) { return this.svc.listDentists(b ? Number(b) : undefined); }
  @Get('slots') slots(@Query('dentistId') d: string, @Query('date') date: string) {
    return this.svc.slots(Number(d), date);
  }

  // patient
  @Roles('patient') @Get('appointments/mine') async mine(@CurrentUser() u: AuthUser) { return hideRisk(u, await this.svc.mine(u.id)); }

  @Roles('patient') @Post('appointments/:id/confirm')
  async confirm(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return hideRisk(u, await this.svc.confirm(u, id)); }

  // patient + secretary can book
  @Roles('patient', 'secretary') @Post('appointments')
  async book(@CurrentUser() u: AuthUser, @Body() body: any) { return hideRisk(u, await this.svc.book(u, body)); }

  @Roles('patient', 'secretary') @Post('appointments/:id/cancel')
  async cancel(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return hideRisk(u, await this.svc.cancel(u, id)); }

  @Roles('patient', 'secretary') @Patch('appointments/:id/reschedule')
  async reschedule(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return hideRisk(u, await this.svc.reschedule(u, id, body));
  }

  // staff
  @Roles('secretary', 'dentist') @Get('appointments')
  list(@CurrentUser() u: AuthUser, @Query() q: any) { return this.svc.list(u, q); }

  @Roles('secretary') @Get('appointments/open-slots')
  open(@Query() q: any) { return this.svc.openSlots(q); }

  @Roles('secretary') @Post('appointments/:id/reassign')
  reassign(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() body: { patientId: number }) {
    return this.svc.reassign(u, id, body.patientId);
  }

  @Roles('secretary') @Patch('appointments/:id/status')
  status(@Param('id', ParseIntPipe) id: number, @Body() body: { status: ApptStatus }) {
    return this.svc.setStatus(id, body.status);
  }

  @Roles('secretary') @Get('dashboard')
  dashboard(@CurrentUser() u: AuthUser) { return this.svc.dashboard(u.branchId); }
}
