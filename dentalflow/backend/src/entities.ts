import {
  Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn,
} from 'typeorm';

export type Role = 
|'patient' 
| 'secretary' 
| 'dentist';

export type ApptStatus = 
|'booked' 
| 'confirmed' 
| 'cancelled' 
| 'completed' 
| 'no_show';

export type OtpPurpose = 
| 'registration'
| 'change_password'
| 'reset_password';

export type MailKind =
  | 'confirmation'
  | 'update'
  | 'reminder24'
  | 'reminder48'
  | 'slot_open'
  | 'otp'
  | 'deletion'
  | 'test';

export type MailStatus =
  | 'sent'
  | 'logged'
  | 'failed'
  | 'no_contact';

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
  @Column({ default: true }) emailVerified: boolean;

}

@Entity('email_otps')
export class EmailOtp {
  @PrimaryGeneratedColumn()id: number;
  @Column() userId: number;
  @Column()email: string;
  @Column()purpose: OtpPurpose;
  @Column()codeHash: string;
  // ISO date strings for PostgreSQL/sql.js compatibility
  @Column()expiresAt: string;
  @Column({ default: 0 }) attempts: number;
  @Column({ default: false }) used: boolean;
  @Column() lastSentAt: string;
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
  @Column({ type: 'varchar', length: 100, nullable: true })religion: string | null;
  @Column({ type: 'varchar', length: 100, nullable: true })nationality: string | null;
  @Column({ type: 'varchar', length: 100, nullable: true })occupation: string | null;

  // FDI tooth number -> condition, e.g. { "11": "Cavity", "36": "Filled" }
  @Column({ type: 'simple-json', nullable: true }) dentalChart: Record<string, string>;
    // Clinical records
  @Column({ type: 'simple-json', nullable: true })medical: Record<string, any> | null;
  @Column({ type: 'simple-json', nullable: true })dentalExam: Record<string, any> | null;
  @Column({ type: 'simple-json', nullable: true })consent: Record<string, any> | null;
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
  @Column({ type: 'varchar', nullable: true })reminder24SentAt: string | null;
  @Column({ type: 'varchar', nullable: true })reminder48SentAt: string | null;
  @Column({ default: 0 })riskScore: number;
  @Column({ default: 'low' })riskLevel: string;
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
  @Column({ type: 'text', nullable: true })
  additionalRequests: string | null;

  @Column({ default: false })
  includeClinicalRecords: boolean;

  @Column({ default: 'awaiting_otp' })
  status: string;

  // Clinical decision
  @Column({ type: 'varchar', nullable: true })
  clinicalDecision: string | null;

  // Affidavit
  @Column({ type: 'varchar', nullable: true })
  affidavitKey: string | null;

  @Column({ type: 'varchar', nullable: true })
  affidavitName: string | null;

  @Column({ type: 'varchar', nullable: true })
  affidavitMime: string | null;

  @Column({ type: 'varchar', nullable: true })
  affidavitUploadedAt: string | null;

  // OTP
  @Column({ type: 'varchar', nullable: true })
  otpHash: string | null;

  @Column({ type: 'varchar', nullable: true })
  otpExpiresAt: string | null;

  @Column({ type: 'varchar', nullable: true })
  otpSentAt: string | null;

  @Column({ default: 0 })
  otpAttempts: number;

  @Column({ type: 'varchar', nullable: true })
  verifiedAt: string | null;

  // Execution
  @Column({ type: 'varchar', nullable: true })
  executeAfter: string | null;

  @Column({ type: 'varchar', nullable: true })
  completedAt: string | null;

  @Column({ type: 'text', nullable: true })
  outcome: string | null;

  @CreateDateColumn()
  createdAt: Date;
}



@Entity('audit_logs')
export class AuditLog {
  @PrimaryGeneratedColumn() id: number;

  @Column() action: string;

  @Column({ type: 'int', nullable: true })
  patientId: number | null;

  @Column({ type: 'int', nullable: true })
  actorUserId: number | null;

  @Column({ type: 'text', nullable: true })
  detail: string | null;

  @CreateDateColumn() createdAt: Date;
}

@Entity('mail_log')
export class MailLog {
  @PrimaryGeneratedColumn() id: number;
  @Column()kind: MailKind;
  @Column({ nullable: true })appointmentId: number | null;
  @Column({ nullable: true })patientId: number | null;
  @Column({ type: 'varchar', nullable: true })toEmail: string | null;
  @Column({ type: 'text' })subject: string;
  @Column()status: MailStatus;
  @Column({ type: 'text', nullable: true })error: string | null;
  @CreateDateColumn()createdAt: Date;
}
export const ALL_ENTITIES = [
  Branch,
  Service,
  User,
  EmailOtp,
  Patient,
  Appointment,
  TreatmentNote,
  DeletionRequest,
  AuditLog,
  MailLog,
];
