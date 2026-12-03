import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import {
  allSlots,
  AuthUser,
  CLINIC,
  fromMin,
  isValidDate,
  nowTimeStr,
  toMin,
  todayStr,
  weekday,
} from '../common';
import {
  Appointment,
  ApptStatus,
  Branch,
  DeletionRequest,
  MailLog,
  Patient,
  Service,
  User,
} from '../entities';
import { NotifyService } from '../reminders/notify.service';
import { RiskService } from '../risk/risk.service';

export const ACTIVE_STATUSES: ApptStatus[] = ['scheduled', 'booked', 'confirmed'];

function isUniqueConstraintError(e: any): boolean {
  const code = e?.code ?? e?.driverError?.code;
  if (code === '23505' || code === 'SQLITE_CONSTRAINT' || code === 'SQLITE_CONSTRAINT_UNIQUE') {
    return true;
  }
  return /unique|duplicate/i.test(String(e?.message || ''));
}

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
    private dataSource: DataSource,
    private notify: NotifyService,
    private risk: RiskService,
  ) {}

  private runAtomic<T>(fn: (manager: EntityManager) => Promise<T>): Promise<T> {
    if (this.dataSource.options.type === 'postgres') {
      return this.dataSource.transaction(fn);
    }
    return fn(this.repo.manager);
  }

  /** Score the appointment, sync patient risk summary, and email the patient. */
  private async afterBooked(a: Appointment, updated = false) {
    try {
      const r = await this.risk.refresh(a);
      await this.patients.update(a.patientId, {
        lateCancellationsCount: r.lateCancels,
        noShowRiskScore: r.score,
      });
      await this.notify.confirmation(a, updated);
    } catch {
      /* logged by MailService */
    }
  }

  private async syncPatientRisk(patientId: number) {
    try {
      const r = await this.risk.forPatient(patientId);
      await this.patients.update(patientId, {
        lateCancellationsCount: r.lateCancels,
        noShowRiskScore: r.score,
      });
    } catch {
      /* ignore */
    }
  }

  // ---------- reference data ----------
  listBranches() {
    return this.branches.find({ order: { id: 'ASC' } });
  }

  listServices() {
    return this.services.find({ order: { id: 'ASC' } });
  }

  listDentists(branchId?: number) {
    return this.users
      .find({ where: { role: 'dentist', ...(branchId ? { branchId } : {}) }, order: { id: 'ASC' } })
      .then((us) => us.map((u) => ({ id: u.id, name: `Dr. ${u.firstName} ${u.lastName}`, branchId: u.branchId })));
  }

  // ---------- slots ----------
  private slotKey(dentistId: number, date: string, time: string) {
    return `${dentistId}|${date}|${time}`;
  }

  async slots(dentistId: number, date: string) {
    if (!dentistId) throw new BadRequestException('Please select a dentist');
    if (!isValidDate(date)) throw new BadRequestException('Invalid date');
    if (CLINIC.closedWeekdays.includes(weekday(date))) return { date, closed: true, slots: [] };
    const taken = await this.repo.find({ where: { dentistId, date, status: In(ACTIVE_STATUSES) } });
    const takenTimes = new Set(taken.map((a) => a.startTime));
    const today = todayStr();
    const slots = allSlots().map((time) => {
      const past = date < today || (date === today && time <= nowTimeStr());
      return { time, available: !takenTimes.has(time) && !past };
    });
    return { date, closed: false, slots };
  }

  private async assertSlotBookable(
    manager: EntityManager,
    dentistId: number,
    date: string,
    time: string,
    ignoreId?: number,
  ) {
    if (!isValidDate(date)) throw new BadRequestException('Please select a valid date');
    if (!allSlots().includes(time)) throw new BadRequestException('Please select a valid time slot');
    if (CLINIC.closedWeekdays.includes(weekday(date))) throw new BadRequestException('The clinic is closed on that day');
    if (date < todayStr() || (date === todayStr() && time <= nowTimeStr())) {
      throw new BadRequestException('That time has already passed');
    }
    const clash = await manager.getRepository(Appointment).findOne({
      where: { dentistId, date, startTime: time, status: In(ACTIVE_STATUSES) },
    });
    if (clash && clash.id !== ignoreId) {
      throw new ConflictException('That slot is no longer available. Please choose another.'); // TC-004
    }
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

    const [patient, dentist, service] = await Promise.all([
      this.patients.findOne({ where: { id: patientId } }),
      this.users.findOne({ where: { id: dto.dentistId, role: 'dentist' } }),
      this.services.findOne({ where: { id: dto.serviceId } }),
    ]);
    if (!patient) throw new NotFoundException('Patient not found');
    if (!dentist) throw new NotFoundException('Dentist not found');
    if (!service) throw new BadRequestException('Please select a dental service');

    const end = fromMin(toMin(dto.startTime) + CLINIC.slotMinutes);
    const notesText = dto.notes ? String(dto.notes).trim() : undefined;

    let saved: Appointment;
    try {
      saved = await this.runAtomic(async (manager) => {
        await this.assertSlotBookable(manager, dentist.id, dto.date, dto.startTime);
        const apptRepo = manager.getRepository(Appointment);
        const count = await apptRepo.count({ where: { date: dto.date } });
        const appt = apptRepo.create({
          reference: `APT-${dto.date.replace(/-/g, '')}-${String(count + 1).padStart(4, '0')}-${Math.floor(Math.random() * 900 + 100)}`,
          patientId,
          dentistId: dentist.id,
          serviceId: service.id,
          branchId: dentist.branchId,
          appointmentTime: new Date(`${dto.date}T${dto.startTime}:00+08:00`).toISOString(),
          date: dto.date,
          startTime: dto.startTime,
          endTime: end,
          status: 'booked',
          slotKey: this.slotKey(dentist.id, dto.date, dto.startTime),
          reasonForVisit: notesText ?? null,
          notes: notesText,
          createdByUserId: actor.id,
        });
        return apptRepo.save(appt);
      });
    } catch (e: any) {
      if (e instanceof ConflictException || e instanceof BadRequestException || e instanceof NotFoundException) {
        throw e;
      }
      if (isUniqueConstraintError(e)) {
        throw new ConflictException('That slot is no longer available. Please choose another.');
      }
      throw e;
    }

    await this.afterBooked(saved);
    return this.enrichOne(saved.id);
  }

  // ---------- read ----------
  private async enrich(list: Appointment[]) {
    if (!list.length) return [];
    const pIds = [...new Set(list.map((a) => a.patientId))];
    const uIds = [...new Set(list.map((a) => a.dentistId))];
    const sIds = [...new Set(list.map((a) => a.serviceId).filter(Boolean))];
    const bIds = [...new Set(list.map((a) => a.branchId).filter(Boolean))];

    const [ps, us, ss, bs] = await Promise.all([
      this.patients.find({ where: { id: In(pIds) } }),
      this.users.find({ where: { id: In(uIds) } }),
      sIds.length ? this.services.find({ where: { id: In(sIds) } }) : Promise.resolve([]),
      bIds.length ? this.branches.find({ where: { id: In(bIds) } }) : Promise.resolve([]),
    ]);

    const pm = new Map(ps.map((p) => [p.id, p]));
    const um = new Map(us.map((u) => [u.id, u]));
    const sm = new Map(ss.map((s) => [s.id, s]));
    const bm = new Map(bs.map((b) => [b.id, b]));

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
        branchName: bm.get(a.branchId)?.name,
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
    const list = await this.repo.find({
      where: { patientId: p.id },
      order: { date: 'DESC', startTime: 'DESC' },
    });
    return this.enrich(list);
  }

  async list(
    actor: AuthUser,
    q: { date?: string; from?: string; to?: string; status?: string; branchId?: string; dentistId?: string; patientId?: string },
  ) {
    const qb = this.repo.createQueryBuilder('a');
    if (q.date) qb.andWhere('a.date = :date', { date: q.date });
    if (q.from) qb.andWhere('a.date >= :from', { from: q.from });
    if (q.to) qb.andWhere('a.date <= :to', { to: q.to });
    if (q.status) qb.andWhere('a.status = :status', { status: q.status });
    if (q.patientId) qb.andWhere('a.patientId = :patientId', { patientId: Number(q.patientId) });

    if (actor.role === 'secretary') {
      // Secretary views assigned branch only (SPEC.md)
      const branchScope = actor.branchId ?? (q.branchId ? Number(q.branchId) : undefined);
      if (branchScope) qb.andWhere('a.branchId = :branchId', { branchId: branchScope });
      if (q.dentistId) qb.andWhere('a.dentistId = :dentistId', { dentistId: Number(q.dentistId) });
    } else if (actor.role === 'dentist') {
      // Dentist views own schedule across both branches, with optional branch filter (SPEC.md)
      qb.andWhere('a.dentistId = :me', { me: actor.id });
      if (q.branchId) qb.andWhere('a.branchId = :branchId', { branchId: Number(q.branchId) });
    }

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
    } else if (actor.role === 'secretary' && actor.branchId && a.branchId !== actor.branchId) {
      throw new ForbiddenException('You can only manage appointments in your assigned branch.');
    } else if (actor.role === 'dentist' && a.dentistId !== actor.id) {
      throw new ForbiddenException('You can only manage your own scheduled appointments.');
    }
    return a;
  }

  async cancel(actor: AuthUser, id: number) {
    const a = await this.load(actor, id);
    if (a.status === 'cancelled') return this.enrichOne(a.id);
    if (!ACTIVE_STATUSES.includes(a.status)) {
      throw new BadRequestException(`A ${a.status} appointment cannot be cancelled`);
    }
    a.status = 'cancelled';
    a.slotKey = null; // frees the slot immediately (REQ-05)
    a.cancelledAt = new Date().toISOString();
    await this.repo.save(a);
    await this.syncPatientRisk(a.patientId);
    try {
      await this.notify.cancelled(a);
      await this.notify.slotOpen(a); // REQ-07
    } catch {
      /* logged by MailService */
    }
    return this.enrichOne(a.id);
  }

  async reschedule(actor: AuthUser, id: number, dto: { date: string; startTime: string; dentistId?: number }) {
    const existing = await this.load(actor, id);
    const dentistId = dto.dentistId || existing.dentistId;
    if (existing.status === 'cancelled' && actor.role === 'patient') {
      throw new BadRequestException('Cancelled appointments can only be restored by the clinic');
    }
    if (!['scheduled', 'booked', 'confirmed', 'cancelled'].includes(existing.status)) {
      throw new BadRequestException(`A ${existing.status} appointment cannot be rescheduled`);
    }

    const dentist = await this.users.findOne({ where: { id: dentistId, role: 'dentist' } });
    if (!dentist) throw new NotFoundException('Dentist not found');

    let updated: Appointment;
    try {
      updated = await this.runAtomic(async (manager) => {
        await this.assertSlotBookable(manager, dentistId, dto.date, dto.startTime, existing.id);
        const apptRepo = manager.getRepository(Appointment);
        const a = await apptRepo.findOne({ where: { id: existing.id } });
        if (!a) throw new NotFoundException('The appointment cannot be found');
        a.dentistId = dentistId;
        a.branchId = dentist.branchId;
        a.appointmentTime = new Date(`${dto.date}T${dto.startTime}:00+08:00`).toISOString();
        a.date = dto.date;
        a.startTime = dto.startTime;
        a.endTime = fromMin(toMin(dto.startTime) + CLINIC.slotMinutes);
        a.status = 'booked';
        a.cancelledAt = null;
        a.slotKey = this.slotKey(dentistId, dto.date, dto.startTime);
        a.reminder24SentAt = null;
        a.reminder48SentAt = null; // new time: reminders start over
        return apptRepo.save(a);
      });
    } catch (e: any) {
      if (e instanceof ConflictException || e instanceof BadRequestException || e instanceof NotFoundException) {
        throw e;
      }
      if (isUniqueConstraintError(e)) {
        throw new ConflictException('That slot is no longer available. Please choose another.');
      }
      throw e;
    }

    await this.afterBooked(updated, true);
    return this.enrichOne(updated.id);
  }

  /** The patient confirms they will attend (the reply to a reminder). */
  async confirm(actor: AuthUser, id: number) {
    const a = await this.load(actor, id);
    if (a.status === 'confirmed') return this.enrichOne(a.id);
    if (a.status !== 'booked' && a.status !== 'scheduled') {
      throw new BadRequestException(`A ${a.status} appointment cannot be confirmed`);
    }
    a.status = 'confirmed';
    await this.repo.save(a);
    await this.notify.markConfirmed(a.id);
    return this.enrichOne(a.id);
  }

  async setStatus(actor: AuthUser, id: number, status: ApptStatus) {
    const a = await this.load(actor, id);
    if (!['confirmed', 'completed', 'no_show', 'booked', 'scheduled'].includes(status)) {
      throw new BadRequestException('Unsupported status (use cancel/reschedule for those)');
    }
    if (a.status === 'cancelled') {
      throw new BadRequestException('Restore or reschedule the cancelled appointment first');
    }
    a.status = status;
    // a no-show or completed visit frees future booking semantics while keeping historical slotKey
    await this.repo.save(a);
    if (status === 'completed' || status === 'no_show') {
      await this.syncPatientRisk(a.patientId);
    }
    return this.enrichOne(a.id);
  }

  // ---------- open slots (cancelled appointments) ----------
  async openSlots(q: { date?: string; branchId?: string }) {
    const from = q.date || todayStr();
    const qb = this.repo
      .createQueryBuilder('a')
      .where("a.status = 'cancelled'")
      .andWhere('a.date >= :from', { from });
    if (q.date) qb.andWhere('a.date = :from', { from });
    if (q.branchId) qb.andWhere('a.branchId = :b', { b: Number(q.branchId) });

    const cancelled = await qb.orderBy('a.date', 'ASC').addOrderBy('a.startTime', 'ASC').getMany();
    const out: any[] = [];
    const seen = new Set<string>();
    const rows = await this.enrich(cancelled);
    for (const a of rows) {
      const key = this.slotKey(a.dentistId, a.date, a.startTime);
      if (seen.has(key)) continue;
      const taken = await this.repo.findOne({
        where: { dentistId: a.dentistId, date: a.date, startTime: a.startTime, status: In(ACTIVE_STATUSES) },
      });
      const past = a.date < todayStr() || (a.date === todayStr() && a.startTime <= nowTimeStr());
      if (taken || past) continue;
      seen.add(key);
      out.push(a);
    }
    return out;
  }

  // ---------- secretary dashboard ----------
  async dashboard(branchId?: number) {
    const today = todayStr();
    const base = this.repo.createQueryBuilder('a').where('a.date = :today', { today });
    if (branchId) base.andWhere('a.branchId = :b', { b: branchId });
    const todays = await this.enrich(await base.orderBy('a.startTime', 'ASC').getMany());
    const active = todays.filter((a) => ACTIVE_STATUSES.includes(a.status));

    const upcomingQb = this.repo
      .createQueryBuilder('a')
      .where('a.date >= :today', { today })
      .andWhere("a.status IN ('scheduled','booked','confirmed')");
    if (branchId) upcomingQb.andWhere('a.branchId = :b', { b: branchId });
    const upcoming = await this.enrich(await upcomingQb.getMany());

    const since = new Date(Date.now() - 24 * 3600_000);
    return {
      highRisk: upcoming.filter((a) => a.riskLevel === 'high'), // REQ-09 / REQ-31
      awaitingResponse: upcoming.filter((a) => ['booked', 'scheduled'].includes(a.status) && a.reminder24SentAt),
      mailFailedLast24h: await this.mailLogs
        .createQueryBuilder('m')
        .where("m.status = 'failed'")
        .andWhere('m.createdAt >= :since', { since })
        .getCount(),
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
