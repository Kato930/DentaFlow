import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable,
  NotFoundException, Param, ParseIntPipe, Patch, Post, Query,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository } from 'typeorm';
import { AuthUser, CurrentUser, Roles } from './common';
import { DeletionRequest, Patient, TreatmentNote, User } from './entities';

const PROFILE_FIELDS = [
  'firstName', 'middleName', 'lastName', 'sex', 'birthday', 'address', 'email', 'phone',
  'allergies', 'medicalHistory', 'dentalHistory', 'dentalChart', 'branchId',
] as const;

@Injectable()
export class PatientsService {
  constructor(
    @InjectRepository(Patient) public repo: Repository<Patient>,
    @InjectRepository(TreatmentNote) private notes: Repository<TreatmentNote>,
    @InjectRepository(User) private users: Repository<User>,
    @InjectRepository(DeletionRequest) private deletions: Repository<DeletionRequest>,
  ) {}

  async nextPatientNo() {
    const count = await this.repo.count();
    let n = count + 1;
    // guard against gaps/collisions
    while (await this.repo.findOne({ where: { patientNo: `P-${String(n).padStart(6, '0')}` } })) n++;
    return `P-${String(n).padStart(6, '0')}`;
  }

  findDuplicate(firstName: string, lastName: string, birthday?: string) {
    const qb = this.repo.createQueryBuilder('p')
      .where('LOWER(p.firstName) = :f', { f: (firstName || '').trim().toLowerCase() })
      .andWhere('LOWER(p.lastName) = :l', { l: (lastName || '').trim().toLowerCase() });
    if (birthday) qb.andWhere('p.birthday = :b', { b: birthday });
    return qb.getOne();
  }

  validate(d: Partial<Patient>, requireAll: boolean) {
    const errors: string[] = [];
    const need = ['firstName', 'lastName', 'birthday'] as const;
    for (const f of need) {
      if ((requireAll || f in d) && !String(d[f] ?? '').trim()) errors.push(`${f} is required`);
    }
    if (d.birthday && !/^\d{4}-\d{2}-\d{2}$/.test(d.birthday)) errors.push('birthday must be YYYY-MM-DD');
    if (d.email && !/^\S+@\S+\.\S+$/.test(d.email)) errors.push('email is invalid');
    if (errors.length) throw new BadRequestException(errors);
  }

  async create(d: Partial<Patient>, opts: { force?: boolean } = {}) {
    this.validate(d, true);
    if (!opts.force) {
      const dup = await this.findDuplicate(d.firstName, d.lastName, d.birthday);
      if (dup) {
        // TC-027: possible duplicate -> let secretary review the existing record instead
        throw new ConflictException({
          message: 'A patient with the same name and birthday already exists.',
          existing: { id: dup.id, patientNo: dup.patientNo },
        });
      }
    }
    const p = this.repo.create({ ...d, patientNo: await this.nextPatientNo() });
    p.incomplete = !(p.phone || p.email) || !p.address; // REQ-21
    return this.repo.save(p);
  }

  async search(q: string, branchId?: number) {
    const term = (q || '').trim().toLowerCase();
    const qb = this.repo.createQueryBuilder('p');
    if (term) {
      qb.where(new Brackets((w) => {
        w.where('LOWER(p.firstName) LIKE :t', { t: `%${term}%` })
          .orWhere('LOWER(p.lastName) LIKE :t', { t: `%${term}%` })
          .orWhere('LOWER(p.middleName) LIKE :t', { t: `%${term}%` })
          .orWhere('LOWER(p.patientNo) LIKE :t', { t: `%${term}%` })
          .orWhere("LOWER(p.firstName || ' ' || p.lastName) LIKE :t", { t: `%${term}%` });
      }));
    }
    if (branchId) qb.andWhere('(p.branchId = :b OR p.branchId IS NULL)', { b: branchId });
    return qb.orderBy('p.lastName', 'ASC').addOrderBy('p.firstName', 'ASC').limit(50).getMany();
  }

  async get(id: number) {
    const p = await this.repo.findOne({ where: { id } });
    if (!p) throw new NotFoundException('No matching patient record was found');
    return p;
  }

  async byUser(userId: number) {
    const p = await this.repo.findOne({ where: { userId } });
    if (!p) throw new NotFoundException('No patient profile linked to this account');
    return p;
  }

  async update(id: number, d: Partial<Patient>) {
    const p = await this.get(id);
    const clean: any = {};
    for (const f of PROFILE_FIELDS) if (f in d) clean[f] = (d as any)[f];
    this.validate(clean, false);
    Object.assign(p, clean);
    p.incomplete = !(p.phone || p.email) || !p.address;
    return this.repo.save(p);
  }

  notesFor(patientId: number) {
    return this.notes.createQueryBuilder('n')
      .where('n.patientId = :patientId', { patientId })
      .orderBy('n.createdAt', 'DESC').addOrderBy('n.id', 'DESC').getMany(); // REQ-29
  }

  async addNote(patientId: number, dentistId: number, d: Partial<TreatmentNote>) {
    await this.get(patientId); // TC-024: refuse when patient record can't be found
    const errors: string[] = [];
    if (!String(d.diagnosis || '').trim()) errors.push('diagnosis is required');
    if (!String(d.procedure || '').trim()) errors.push('procedure is required');
    if (errors.length) throw new BadRequestException(errors); // TC-025
    return this.notes.save(this.notes.create({
      patientId, dentistId, appointmentId: d.appointmentId,
      diagnosis: d.diagnosis.trim(), procedure: d.procedure.trim(),
      materials: d.materials, nextSteps: d.nextSteps,
    }));
  }

  async requestDeletion(patientId: number, d: Partial<DeletionRequest>) {
    if (!String(d.reason || '').trim()) throw new BadRequestException('Please give a reason for deletion');
    return this.deletions.save(this.deletions.create({
      patientId, reason: d.reason, additionalRequests: d.additionalRequests,
      includeClinicalRecords: !!d.includeClinicalRecords,
    }));
  }

  pendingDeletions() {
    return this.deletions.find({ where: { status: 'pending' }, order: { createdAt: 'DESC' } });
  }
}

@Controller()
export class PatientsController {
  constructor(private svc: PatientsService) {}

  // ---- patient self-service (UC-10, patient portal PB-12) ----
  @Roles('patient') @Get('patients/me')
  async me(@CurrentUser() u: AuthUser) {
    const p = await this.svc.byUser(u.id);
    return { ...p, notes: await this.svc.notesFor(p.id) };
  }

  @Roles('patient') @Post('patients/me/deletion-request')
  async requestDeletion(@CurrentUser() u: AuthUser, @Body() body: any) {
    const p = await this.svc.byUser(u.id);
    return this.svc.requestDeletion(p.id, body);
  }

  // ---- staff ----
  @Roles('secretary', 'dentist') @Get('patients')
  search(@Query('search') q: string, @Query('branchId') branchId?: string) {
    return this.svc.search(q, branchId ? Number(branchId) : undefined);
  }

  @Roles('secretary') @Post('patients')
  create(@CurrentUser() u: AuthUser, @Body() body: any, @Query('force') force?: string) {
    return this.svc.create({ branchId: u.branchId, ...body }, { force: force === 'true' });
  }

  @Roles('secretary', 'dentist') @Get('patients/:id')
  async get(@Param('id', ParseIntPipe) id: number) {
    const p = await this.svc.get(id);
    return { ...p, notes: await this.svc.notesFor(id) };
  }

  @Roles('secretary') @Patch('patients/:id')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return this.svc.update(id, body);
  }

  @Roles('secretary', 'dentist') @Get('patients/:id/notes')
  notes(@Param('id', ParseIntPipe) id: number) { return this.svc.notesFor(id); }

  @Roles('dentist') @Post('patients/:id/notes')
  addNote(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Body() body: any) {
    return this.svc.addNote(id, u.id, body);
  }

  @Roles('secretary') @Get('deletion-requests')
  deletions() { return this.svc.pendingDeletions(); }
}
