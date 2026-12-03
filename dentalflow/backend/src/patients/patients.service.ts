import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository } from 'typeorm';
import { DeletionRequest, DentalChart, Patient } from '../entities';
import { ALLERGENS, normalizeChart, validateChart, validateConsent, validateExam, validateMedical } from '../records/pda';

const PROFILE_FIELDS = [
  'firstName', 'middleName', 'lastName', 'sex', 'birthday', 'address', 'email', 'phone',
  'emergencyContactName', 'emergencyContactNumber', 'bloodType',
  'allergies', 'medicalHistory', 'dentalHistory', 'branchId',
  // PDA Patient Information Record
  'religion', 'nationality', 'occupation', 'nickname', 'dentalInsurance', 'insuranceEffectiveDate', 'homePhone', 'officePhone',
  'faxNo', 'guardianName', 'guardianOccupation', 'referredBy', 'consultReason', 'previousDentist', 'lastDentalVisit',
] as const;

@Injectable()
export class PatientsService {
  constructor(
    @InjectRepository(Patient) public repo: Repository<Patient>,
    @InjectRepository(DentalChart) private chartRepo: Repository<DentalChart>,
    @InjectRepository(DeletionRequest) private deletions: Repository<DeletionRequest>,
  ) {}

  async nextPatientNo() {
    const count = await this.repo.count();
    let n = count + 1;
    while (await this.repo.findOne({ where: { patientNo: `P-${String(n).padStart(6, '0')}` } })) n++;
    return `P-${String(n).padStart(6, '0')}`;
  }

  findDuplicate(firstName: string, lastName: string, birthday?: string) {
    const qb = this.repo
      .createQueryBuilder('p')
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
        // TC-027: possible duplicate -> let secretary open existing record instead
        throw new ConflictException({
          message: 'A patient with the same name and birthday already exists.',
          existing: { id: dup.id, patientNo: dup.patientNo },
        });
      }
    }
    const p = this.repo.create({ ...d, patientNo: await this.nextPatientNo() });
    p.incomplete = !(p.phone || p.email) || !p.address; // REQ-21
    const saved = await this.repo.save(p);
    if (saved.dentalChart && Object.keys(saved.dentalChart).length) {
      await this.syncDentalChartRows(saved.id, saved.userId ?? null, saved.dentalChart, saved.userId ?? null);
    }
    return saved;
  }

  async search(q: string, branchId?: number) {
    const term = (q || '').trim().toLowerCase();
    const qb = this.repo.createQueryBuilder('p');
    if (term) {
      qb.where(
        new Brackets((w) => {
          w.where('LOWER(p.firstName) LIKE :t', { t: `%${term}%` })
            .orWhere('LOWER(p.lastName) LIKE :t', { t: `%${term}%` })
            .orWhere('LOWER(p.middleName) LIKE :t', { t: `%${term}%` })
            .orWhere('LOWER(p.patientNo) LIKE :t', { t: `%${term}%` })
            .orWhere("LOWER(p.firstName || ' ' || p.lastName) LIKE :t", { t: `%${term}%` })
            .orWhere("LOWER(p.lastName || ', ' || p.firstName) LIKE :t", { t: `%${term}%` });
        }),
      );
    }
    if (branchId) qb.andWhere('(p.branchId = :b OR p.branchId IS NULL)', { b: branchId });
    const list = await qb.orderBy('p.lastName', 'ASC').addOrderBy('p.firstName', 'ASC').limit(50).getMany();
    if (!term) return list;

    // Rank exact patient ID and exact/prefix name matches first (REQ-15)
    const rank = (p: Patient) => {
      const no = (p.patientNo || '').toLowerCase();
      const first = (p.firstName || '').toLowerCase();
      const last = (p.lastName || '').toLowerCase();
      const full = `${first} ${last}`;
      if (no === term) return 0;
      if (full === term || last === term || first === term) return 1;
      if (no.startsWith(term) || full.startsWith(term) || last.startsWith(term) || first.startsWith(term)) return 2;
      return 3;
    };
    return [...list].sort((a, b) => rank(a) - rank(b));
  }

  async get(id: number) {
    const p = await this.repo.findOne({ where: { id } });
    if (!p) throw new NotFoundException('No matching patient record was found');
    const chartRows = await this.chartRepo.find({ where: { patientId: id } });
    if (chartRows.length && (!p.dentalChart || Object.keys(p.dentalChart).length === 0)) {
      const map: Record<string, string> = {};
      for (const row of chartRows) map[String(row.toothNumber)] = row.condition;
      p.dentalChart = map;
    }
    p.dentalChart = normalizeChart(p.dentalChart); // charts saved before the PDA legend are shown in legend codes
    return p;
  }

  async getChartRows(patientId: number) {
    return this.chartRepo.find({ where: { patientId }, order: { toothNumber: 'ASC' } });
  }

  async byUser(userId: number) {
    const p = await this.repo.findOne({ where: { userId } });
    if (!p) throw new NotFoundException('No patient profile linked to this account');
    p.dentalChart = normalizeChart(p.dentalChart);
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

  private async syncDentalChartRows(
    patientId: number,
    userId: number | null,
    chart: Record<string, string>,
    updatedBy: number | null,
  ) {
    const existing = await this.chartRepo.find({ where: { patientId } });
    const byTooth = new Map(existing.map((r) => [r.toothNumber, r]));
    const wanted = new Set<number>();

    for (const [toothStr, condition] of Object.entries(chart)) {
      const toothNumber = Number(toothStr);
      if (!Number.isInteger(toothNumber)) continue;
      wanted.add(toothNumber);
      const cur = byTooth.get(toothNumber);
      if (cur) {
        if (cur.condition !== condition || cur.updatedBy !== updatedBy) {
          cur.condition = condition;
          cur.updatedBy = updatedBy;
          cur.userId = userId;
          await this.chartRepo.save(cur);
        }
      } else {
        await this.chartRepo.save(
          this.chartRepo.create({
            patientId,
            userId,
            toothNumber,
            condition,
            updatedBy,
          }),
        );
      }
    }

    for (const row of existing) {
      if (!wanted.has(row.toothNumber)) {
        await this.chartRepo.delete({ id: row.id });
      }
    }
  }

  /**
   * The clinical sections of the PDA form: medical history (page 1), informed consent (page 2)
   * and the dental record chart with its examination sections (page 3). Secretary and dentist both fill these in.
   */
  async updateClinical(id: number, d: any, actorUserId?: number | null) {
    const p = await this.get(id);
    if (d.dentalChart !== undefined) {
      const validated = validateChart(d.dentalChart);
      p.dentalChart = validated;
      await this.syncDentalChartRows(p.id, p.userId ?? null, validated, actorUserId ?? null);
    }
    if (d.dentalExam !== undefined) p.dentalExam = validateExam(d.dentalExam);
    if (d.consent !== undefined) p.consent = validateConsent(d.consent);
    if (d.medical !== undefined) {
      const m = validateMedical(d.medical);
      p.medical = m;
      const allergies = [
        ...m.allergies.filter((a) => a !== ALLERGENS[ALLERGENS.length - 1]),
        ...(m.allergyOther ? [m.allergyOther] : []),
      ];
      p.allergies = allergies.join(', ') || (null as any);
      const conds = [
        ...m.conditions.filter((c) => c !== 'Other'),
        ...(m.conditionOther ? [m.conditionOther] : []),
      ];
      p.medicalHistory = conds.join(', ') || (null as any);
      if (m.bloodType) p.bloodType = m.bloodType;
    }
    return this.repo.save(p);
  }

  pendingDeletions() {
    return this.deletions.find({ where: { status: 'pending' }, order: { createdAt: 'DESC' } });
  }
}
