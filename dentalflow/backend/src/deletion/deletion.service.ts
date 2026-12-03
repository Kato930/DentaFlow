import {
  BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as crypto from 'crypto';
import { In, Repository } from 'typeorm';
import { AuthUser, JWT_SECRET } from '../common';
import { Appointment, AuditLog, DeletionRequest, Patient, TreatmentNote, User } from '../entities';
import { MailService } from '../mail/mail.service';
import { deletionProceedMail, deletionScheduledMail, otpMail } from '../mail/mail.templates';
import { StorageService } from '../storage/storage.service';
import { startMs } from '../risk/risk.service';

const OTP_MINUTES = 10;
const OTP_MAX_ATTEMPTS = 5;
const RESEND_SECONDS = 60;
const holdHours = () => Number(process.env.DELETION_HOLD_HOURS ?? 24);

const AFFIDAVIT_MAX_BYTES = 3 * 1024 * 1024;
const MAGIC: Record<string, (b: Buffer) => boolean> = {
  'application/pdf': (b) => b.subarray(0, 5).toString() === '%PDF-',
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8,
  'image/png': (b) => b.subarray(1, 4).toString() === 'PNG',
};
const EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };

const mask = (e: string) => e.replace(/^(.).*(@.*)$/, '$1***$2');
const hash = (otp: string, id: number) => crypto.createHash('sha256').update(`${otp}:${id}:${JWT_SECRET}`).digest('hex');

/**
 * Account deletion with email OTP (UC-10, REQ-37):
 * form -> OTP email -> verified -> 24-hour hold (patient can cancel) -> deletion runs.
 * Personal details and the login are removed. Clinical records (treatment notes, dental chart) are kept,
 * as clinics must, unless the patient asked for them to be deleted AND the secretary approves.
 */
@Injectable()
export class DeletionService {
  constructor(
    @InjectRepository(DeletionRequest) private reqs: Repository<DeletionRequest>,
    @InjectRepository(Patient) private patients: Repository<Patient>,
    @InjectRepository(User) private users: Repository<User>,
    @InjectRepository(Appointment) private appts: Repository<Appointment>,
    @InjectRepository(TreatmentNote) private notes: Repository<TreatmentNote>,
    @InjectRepository(AuditLog) private audit: Repository<AuditLog>,
    private mail: MailService,
    private storage: StorageService,
  ) {}

  private log(action: string, patientId: number | null, actor: number | null, detail = '') {
    return this.audit.save(this.audit.create({ action, patientId, actorUserId: actor, detail }));
  }

  private async me(u: AuthUser) {
    const patient = await this.patients.findOne({ where: { userId: u.id } });
    if (!patient) throw new NotFoundException('Patient record not found');
    const user = await this.users.findOne({ where: { id: u.id } });
    if (!user) throw new NotFoundException('Account not found');
    return { patient, user };
  }

  private open(patientId: number) {
    return this.reqs.findOne({ where: { patientId, status: In(['awaiting_otp', 'pending']) }, order: { id: 'DESC' } });
  }

  private view(r: DeletionRequest | null) {
    if (!r) return { status: 'none' };
    return {
      id: r.id, status: r.status, includeClinicalRecords: r.includeClinicalRecords, clinicalDecision: r.clinicalDecision,
      hasAffidavit: !!r.affidavitKey, affidavitName: r.affidavitName,
      otpExpiresAt: r.otpExpiresAt, executeAfter: r.executeAfter, createdAt: r.createdAt, outcome: r.outcome,
    };
  }

  async current(u: AuthUser) {
    const { patient } = await this.me(u);
    return this.view(await this.open(patient.id));
  }

  private async sendOtp(r: DeletionRequest, user: User) {
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    r.otpHash = hash(code, r.id);
    r.otpExpiresAt = new Date(Date.now() + OTP_MINUTES * 60_000).toISOString();
    r.otpSentAt = new Date().toISOString();
    r.otpAttempts = 0;
    await this.reqs.save(r);
    const c = otpMail(user.firstName, code, OTP_MINUTES);
    const status = await this.mail.send({ kind: 'otp', to: user.email, patientId: r.patientId, ...c });
    if (status === 'failed') throw new ServiceUnavailableException('We could not send the code email. Please try again in a moment.');
    return status;
  }

  /** Step 1: patient fills the form -> we email a one-time code. */
  async start(u: AuthUser, body: { reason?: string; additionalRequests?: string; includeClinicalRecords?: boolean; affidavit?: { fileName?: string; mime?: string; data?: string } }) {
    // Account only: the OTP is enough. Account + dental records: a signed affidavit of deletion is required too.
    const file = body.includeClinicalRecords ? this.parseAffidavit(body.affidavit) : null;
    if (file && !this.storage.available) throw new ServiceUnavailableException('File storage is not set up on the server, so the affidavit cannot be saved.');
    if (process.env.NODE_ENV === 'production' && !this.mail.configured) {
      throw new ServiceUnavailableException('Email is not set up on the server, so the verification code cannot be sent.');
    }
    const { patient, user } = await this.me(u);
    const existing = await this.open(patient.id);
    if (existing?.status === 'pending') throw new ConflictException('A deletion request is already being processed. You can cancel it from your profile.');
    const r = existing || this.reqs.create({ patientId: patient.id, status: 'awaiting_otp' });
    r.reason = String(body.reason || '').trim();
    r.additionalRequests = body.additionalRequests || (null as any);
    r.includeClinicalRecords = !!body.includeClinicalRecords;
    if (file) {
      const key = `patient-${patient.id}/request-${r.id || 'new'}-${Date.now()}.${EXT[file.mime]}`;
      await this.storage.put(key, file.data, file.mime);
      r.affidavitKey = key; r.affidavitName = file.name; r.affidavitMime = file.mime; r.affidavitUploadedAt = new Date().toISOString();
    } else if (!r.includeClinicalRecords) {
      r.affidavitKey = null; r.affidavitName = null; r.affidavitMime = null; r.affidavitUploadedAt = null;
    }
    await this.reqs.save(r);
    await this.sendOtp(r, user);
    await this.log('deletion_requested', patient.id, u.id, `clinical records requested: ${r.includeClinicalRecords}${r.affidavitKey ? ` (affidavit ${r.affidavitName} attached)` : ''}`);
    return { ...this.view(r), sentTo: mask(user.email) };
  }

  private parseAffidavit(a?: { fileName?: string; mime?: string; data?: string }) {
    if (!a?.data) throw new BadRequestException('To delete your dental records you must attach your signed affidavit of deletion (PDF, JPG or PNG).');
    const mime = String(a.mime || '').toLowerCase();
    if (!EXT[mime]) throw new BadRequestException('The affidavit must be a PDF, JPG or PNG file.');
    const data = Buffer.from(String(a.data).replace(/^data:[^,]*,/, ''), 'base64');
    if (data.length === 0) throw new BadRequestException('The affidavit file is empty.');
    if (data.length > AFFIDAVIT_MAX_BYTES) throw new BadRequestException('The affidavit file is too large. The limit is 3 MB.');
    if (!MAGIC[mime](data)) throw new BadRequestException('That file does not look like a real ' + EXT[mime].toUpperCase() + '. Please upload the signed affidavit again.');
    const name = String(a.fileName || `affidavit.${EXT[mime]}`).replace(/[^\w.\- ]/g, '_').slice(0, 120);
    return { data, mime, name };
  }

  async affidavitFile(id: number) {
    const r = await this.reqs.findOne({ where: { id } });
    if (!r?.affidavitKey) throw new NotFoundException('No affidavit was uploaded for this request.');
    return { data: await this.storage.get(r.affidavitKey), mime: r.affidavitMime || 'application/octet-stream', name: r.affidavitName || 'affidavit' };
  }

  async resend(u: AuthUser) {
    const { patient, user } = await this.me(u);
    const r = await this.open(patient.id);
    if (!r || r.status !== 'awaiting_otp') throw new BadRequestException('There is no deletion request waiting for a code.');
    const wait = r.otpSentAt ? RESEND_SECONDS - (Date.now() - Date.parse(r.otpSentAt)) / 1000 : 0;
    if (wait > 0) throw new BadRequestException(`Please wait ${Math.ceil(wait)} seconds before asking for a new code.`);
    await this.sendOtp(r, user);
    return { ...this.view(r), sentTo: mask(user.email) };
  }

  /** Step 2: patient enters the code -> the hold starts. */
  async verify(u: AuthUser, otp: string) {
    const { patient, user } = await this.me(u);
    const r = await this.open(patient.id);
    if (!r || r.status !== 'awaiting_otp') throw new BadRequestException('There is no deletion request waiting for a code.');
    if (!r.otpHash || !r.otpExpiresAt || Date.parse(r.otpExpiresAt) < Date.now()) {
      throw new BadRequestException('That code has expired. Press "Resend code".');
    }
    if (r.otpAttempts >= OTP_MAX_ATTEMPTS) {
      throw new BadRequestException('Too many wrong codes. Press "Resend code" to get a new one.');
    }
    const ok = /^\d{6}$/.test(String(otp || '')) &&
      crypto.timingSafeEqual(Buffer.from(hash(String(otp), r.id)), Buffer.from(r.otpHash));
    if (!ok) {
      r.otpAttempts++; await this.reqs.save(r);
      throw new BadRequestException(`Incorrect code. ${Math.max(0, OTP_MAX_ATTEMPTS - r.otpAttempts)} tries left.`);
    }
    const now = new Date();
    r.status = 'pending'; r.otpHash = null; r.verifiedAt = now.toISOString();
    r.executeAfter = new Date(now.getTime() + holdHours() * 3600_000).toISOString();
    await this.reqs.save(r);
    await this.log('deletion_verified', patient.id, u.id, `hold until ${r.executeAfter}`);
    const c = deletionScheduledMail(user.firstName, holdHours(), new Date(r.executeAfter).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }));
    await this.mail.send({ kind: 'deletion', to: user.email, patientId: patient.id, ...c });
    return this.view(r);
  }

  /** Patient changes their mind (UC-10 alternative flow 1). Allowed until the hold ends. */
  async cancel(u: AuthUser) {
    const { patient } = await this.me(u);
    const r = await this.open(patient.id);
    if (!r) throw new BadRequestException('There is no deletion request to cancel.');
    r.status = 'cancelled'; r.otpHash = null; r.completedAt = new Date().toISOString(); r.outcome = 'Cancelled by the patient. The account stays active.';
    await this.reqs.save(r);
    await this.log('deletion_cancelled', patient.id, u.id);
    return this.view(r);
  }

  // ---- secretary ----
  async listForStaff() {
    const rows = await this.reqs.find({ where: { status: 'pending' }, order: { id: 'DESC' } });
    const ps = rows.length ? await this.patients.find({ where: { id: In(rows.map((r) => r.patientId)) } }) : [];
    const name = new Map(ps.map((p) => [p.id, `${p.firstName} ${p.lastName}`]));
    return rows.map((r) => ({ ...this.view(r), patientId: r.patientId, patientName: name.get(r.patientId) || '', reason: r.reason, additionalRequests: r.additionalRequests }));
  }

  /** Secretary decides on the patient's request to delete clinical records too. */
  async decideClinical(u: AuthUser, id: number, approve: boolean) {
    const r = await this.reqs.findOne({ where: { id } });
    if (!r) throw new NotFoundException('Request not found');
    if (r.status !== 'pending' || !r.includeClinicalRecords) throw new BadRequestException('This request has no clinical-records decision to make.');
    if (approve && !r.affidavitKey) throw new BadRequestException('Dental records can only be deleted when the patient has provided a signed affidavit of deletion.');
    r.clinicalDecision = approve ? 'approved' : 'denied';
    await this.reqs.save(r);
    await this.log(approve ? 'clinical_deletion_approved' : 'clinical_deletion_denied', r.patientId, u.id, approve ? `on the strength of affidavit ${r.affidavitName}` : '');
    return this.view(r);
  }

  // ---- the job (runs with the reminders) ----
  /** Carries out every request whose hold has ended. Returns how many were completed. */
  async runDue(now = Date.now()): Promise<number> {
    const due = (await this.reqs.find({ where: { status: 'pending' } })).filter((r) => r.executeAfter && Date.parse(r.executeAfter) <= now);
    let done = 0;
    for (const r of due) { try { await this.execute(r); done++; } catch { /* retried on the next run */ } }
    return done;
  }

  private async execute(r: DeletionRequest) {
    const patient = await this.patients.findOne({ where: { id: r.patientId } });
    if (!patient) { r.status = 'completed'; r.completedAt = new Date().toISOString(); r.outcome = 'Patient record was already gone.'; await this.reqs.save(r); return; }
    const user = patient.userId ? await this.users.findOne({ where: { id: patient.userId } }) : null;
    const clinicalGone = r.includeClinicalRecords && r.clinicalDecision === 'approved';
    const clinicalNote = r.includeClinicalRecords
      ? (clinicalGone ? 'Your clinical records are also being deleted, as approved by the clinic.' : 'Your clinical records were kept because the clinic is legally required to retain them.')
      : 'Clinical records the clinic must keep by law are retained without your name.';

    // 1. tell the patient first (their email is removed in the next step)
    if (user) {
      const c = deletionProceedMail(user.firstName, clinicalNote);
      await this.mail.send({ kind: 'deletion', to: user.email, patientId: patient.id, ...c });
    }
    // 2. release future appointments
    const future = await this.appts.find({ where: { patientId: patient.id, status: In(['booked', 'confirmed']) } });
    for (const a of future) {
      if (startMs(a.date, a.startTime) > Date.now()) await this.appts.update(a.id, { status: 'cancelled', slotKey: null, cancelledAt: new Date().toISOString() });
    }
    // 3. remove the login and the personal details
    if (patient.userId) await this.users.delete({ id: patient.userId });
    patient.userId = null as any;
    patient.firstName = 'Deleted'; patient.lastName = 'Patient'; patient.middleName = null as any;
    patient.email = null as any; patient.phone = null as any; patient.address = null as any; patient.birthday = null as any;
    if (clinicalGone) {
      await this.notes.delete({ patientId: patient.id });
      patient.allergies = null as any; patient.medicalHistory = null as any; patient.dentalHistory = null as any; patient.dentalChart = {} as any;
      for (const f of ['consultReason', 'previousDentist', 'lastDentalVisit', 'medical', 'consent', 'dentalExam']) (patient as any)[f] = null;
    }
    // personal details from the PDA information record always go, whatever happens to the clinical records
    for (const f of ['religion', 'nationality', 'nickname', 'occupation', 'dentalInsurance', 'insuranceEffectiveDate', 'homePhone', 'officePhone', 'faxNo', 'guardianName', 'guardianOccupation', 'referredBy']) (patient as any)[f] = null;
    await this.patients.save(patient);
    r.status = 'completed'; r.completedAt = new Date().toISOString();
    r.outcome = clinicalGone ? 'Account and personal details deleted, including clinical records (approved).' : 'Account and personal details deleted. Clinical records retained without identity as required by law.';
    await this.reqs.save(r);
    await this.log('deletion_completed', patient.id, null, r.outcome);
  }
}
