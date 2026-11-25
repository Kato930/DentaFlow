import {
  Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn,
} from 'typeorm';

export type Role = 'patient' | 'secretary' | 'dentist';
export type ApptStatus = 'booked' | 'confirmed' | 'cancelled' | 'completed' | 'no_show';

// NOTE: column types are kept portable (varchar/text/int/boolean/simple-json)
// so the same entities run on Supabase PostgreSQL and on the local sql.js fallback.

@Entity('branches')
export class Branch {
  @PrimaryGeneratedColumn() id: number;
  @Column() name: string;
  @Column() address: string;
  @Column() phone: string;
}

@Entity('services')
export class Service {
  @PrimaryGeneratedColumn() id: number;
  @Column() name: string;
  @Column({ default: 60 }) durationMin: number;
}

@Entity('users')
export class User {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() email: string;
  @Column() passwordHash: string;
  @Column() role: Role;
  @Column() firstName: string;
  @Column() lastName: string;
  @Column({ nullable: true }) branchId: number; // staff only
  @CreateDateColumn() createdAt: Date;
}

@Entity('patients')
export class Patient {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() patientNo: string; // e.g. P-000001
  @Column({ nullable: true }) userId: number; // set when the patient has a portal account
  @Column({ nullable: true }) branchId: number;
  @Column() firstName: string;
  @Column({ nullable: true }) middleName: string;
  @Column() lastName: string;
  @Column({ nullable: true }) sex: string;
  @Column({ nullable: true }) birthday: string; // YYYY-MM-DD
  @Column({ nullable: true }) address: string;
  @Column({ nullable: true }) email: string;
  @Column({ nullable: true }) phone: string;
  @Column({ type: 'text', nullable: true }) allergies: string;
  @Column({ type: 'text', nullable: true }) medicalHistory: string;
  @Column({ type: 'text', nullable: true }) dentalHistory: string;
  // set when the patient accepts the Terms and Conditions and Privacy Policy at sign-up
  @Column({ type: 'varchar', nullable: true }) termsAcceptedAt: string;
  @Column({ type: 'varchar', nullable: true }) policyVersion: string;
  // PDA "Patient Information Record" fields that are not covered above
  @Column({ type: 'varchar', nullable: true }) religion: string;
  @Column({ type: 'varchar', nullable: true }) nationality: string;
  @Column({ type: 'varchar', nullable: true }) nickname: string;
  @Column({ type: 'varchar', nullable: true }) occupation: string;
  @Column({ type: 'varchar', nullable: true }) dentalInsurance: string;
  @Column({ type: 'varchar', nullable: true }) insuranceEffectiveDate: string;
  @Column({ type: 'varchar', nullable: true }) homePhone: string;
  @Column({ type: 'varchar', nullable: true }) officePhone: string;
  @Column({ type: 'varchar', nullable: true }) faxNo: string;
  @Column({ type: 'varchar', nullable: true }) guardianName: string;
  @Column({ type: 'varchar', nullable: true }) guardianOccupation: string;
  @Column({ type: 'varchar', nullable: true }) referredBy: string;
  @Column({ type: 'varchar', nullable: true }) consultReason: string;
  @Column({ type: 'varchar', nullable: true }) previousDentist: string;
  @Column({ type: 'varchar', nullable: true }) lastDentalVisit: string;
  // PDA medical history questionnaire, informed consent record and intraoral exam sections (validated in records/pda.ts)
  @Column({ type: 'simple-json', nullable: true }) medical: any;
  @Column({ type: 'simple-json', nullable: true }) consent: any;
  @Column({ type: 'simple-json', nullable: true }) dentalExam: any;
  // FDI tooth number -> PDA legend code(s), e.g. { "16": "D", "36": "Am Co", "55": "X" } (permanent 11-48, temporary 51-85)
  @Column({ type: 'simple-json', nullable: true }) dentalChart: Record<string, string>;
  @Column({ default: false }) incomplete: boolean; // REQ-21
  @CreateDateColumn() createdAt: Date;
}

@Entity('appointments')
export class Appointment {
  @PrimaryGeneratedColumn() id: number;
  @Index({ unique: true }) @Column() reference: string; // e.g. APT-20261027-0001
  @Column() patientId: number;
  @Column() dentistId: number;
  @Column() serviceId: number;
  @Column() branchId: number;
  @Column() date: string; // YYYY-MM-DD
  @Column() startTime: string; // HH:mm
  @Column() endTime: string;
  @Column({ default: 'booked' }) status: ApptStatus;
  // Unique while the appointment is active, NULL once cancelled -> DB-level
  // protection against double booking (TC-004) that still lets a slot be reused.
  @Index({ unique: true }) @Column({ type: 'varchar', nullable: true }) slotKey: string | null;
  @Column({ type: 'text', nullable: true }) notes: string;
  @Column({ nullable: true }) createdByUserId: number;
  @Column({ type: 'varchar', nullable: true }) cancelledAt: string | null;
  // No-show prediction (REQ-08): 0-100 score and low/medium/high level, refreshed by the reminder job.
  @Column({ type: 'int', nullable: true }) riskScore: number | null;
  @Column({ type: 'varchar', nullable: true }) riskLevel: string | null;
  // ISO timestamps of reminders already sent, so each reminder goes out once (REQ-10, REQ-11).
  @Column({ type: 'varchar', nullable: true }) reminder24SentAt: string | null;
  @Column({ type: 'varchar', nullable: true }) reminder48SentAt: string | null;
  @CreateDateColumn() createdAt: Date;
}

export type MailKind = 'confirmation' | 'reminder_24h' | 'reminder_48h' | 'slot_open' | 'otp' | 'deletion' | 'test';
export type MailStatus = 'sent' | 'logged' | 'failed' | 'no_contact';

/** One row per email attempt: the reminder log (REQ-13). */
@Entity('mail_log')
export class MailLog {
  @PrimaryGeneratedColumn() id: number;
  @Column() kind: MailKind;
  @Column({ type: 'int', nullable: true }) appointmentId: number | null;
  @Column({ type: 'int', nullable: true }) patientId: number | null;
  @Column({ type: 'varchar', nullable: true }) toEmail: string | null;
  @Column() subject: string;
  @Column() status: MailStatus;
  @Column({ type: 'text', nullable: true }) error: string | null;
  @CreateDateColumn() createdAt: Date;
}

@Entity('treatment_notes')
export class TreatmentNote {
  @PrimaryGeneratedColumn() id: number;
  @Column() patientId: number;
  @Column() dentistId: number;
  @Column({ nullable: true }) appointmentId: number;
  @Column({ type: 'text' }) diagnosis: string;
  @Column({ type: 'text' }) procedure: string;
  @Column({ type: 'text', nullable: true }) materials: string;
  @Column({ type: 'text', nullable: true }) nextSteps: string;
  @CreateDateColumn() createdAt: Date;
}

@Entity('deletion_requests')
export class DeletionRequest {
  @PrimaryGeneratedColumn() id: number;
  @Column() patientId: number;
  @Column({ type: 'text' }) reason: string;
  @Column({ type: 'text', nullable: true }) additionalRequests: string;
  @Column({ default: false }) includeClinicalRecords: boolean;
  // awaiting_otp -> pending (24-hour hold) -> completed | cancelled | expired
  @Column({ default: 'awaiting_otp' }) status: string;
  @Column({ type: 'varchar', nullable: true }) otpHash: string | null;
  @Column({ type: 'varchar', nullable: true }) otpExpiresAt: string | null;
  @Column({ type: 'varchar', nullable: true }) otpSentAt: string | null;
  @Column({ type: 'int', default: 0 }) otpAttempts: number;
  @Column({ type: 'varchar', nullable: true }) verifiedAt: string | null;
  @Column({ type: 'varchar', nullable: true }) executeAfter: string | null; // end of the hold
  // Signed affidavit of deletion (required when clinical records are to be deleted). The file lives in private storage.
  @Column({ type: 'varchar', nullable: true }) affidavitKey: string | null;
  @Column({ type: 'varchar', nullable: true }) affidavitName: string | null;
  @Column({ type: 'varchar', nullable: true }) affidavitMime: string | null;
  @Column({ type: 'varchar', nullable: true }) affidavitUploadedAt: string | null;
  @Column({ type: 'varchar', nullable: true }) clinicalDecision: string | null; // approved | denied (secretary, only if clinical records were requested)
  @Column({ type: 'varchar', nullable: true }) completedAt: string | null;
  @Column({ type: 'text', nullable: true }) outcome: string | null;
  @CreateDateColumn() createdAt: Date;
}

/** Append-only record of privacy actions: who asked, what was decided, what was removed (UC-10). */
@Entity('audit_log')
export class AuditLog {
  @PrimaryGeneratedColumn() id: number;
  @Column() action: string;
  @Column({ type: 'int', nullable: true }) patientId: number | null;
  @Column({ type: 'int', nullable: true }) actorUserId: number | null;
  @Column({ type: 'text', nullable: true }) detail: string | null;
  @CreateDateColumn() createdAt: Date;
}

export const ALL_ENTITIES = [
  Branch, Service, User, Patient, Appointment, TreatmentNote, DeletionRequest, MailLog, AuditLog,
];
