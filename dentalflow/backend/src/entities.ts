import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type Role = 'patient' | 'secretary' | 'dentist';

export type ApptStatus =
  | 'scheduled'
  | 'booked'
  | 'confirmed'
  | 'cancelled'
  | 'completed'
  | 'no_show';

export type OtpPurpose =
  | 'registration'
  | 'change_password'
  | 'reset_password';

export type DeletionScope = 'profile_only' | 'profile_and_records';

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

export type ReminderType = '24h' | '48h' | 'confirmation';
export type ReminderStatus = 'sent' | 'failed';

// NOTE: column types are kept portable (varchar/text/int/boolean/simple-json)
// so the same entities run on Supabase PostgreSQL and on the local sql.js fallback.
const timestampColType = () => (process.env.DATABASE_URL ? 'timestamptz' : 'varchar');

@Entity('users')
export class User {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 255 })
  email: string;

  @Column({ name: 'hashed_password', type: 'text' })
  passwordHash: string;

  @Column({ name: 'user_type', type: 'varchar', length: 20 })
  role: Role;

  @Column({ name: 'first_name', type: 'varchar', length: 100 })
  firstName: string;

  @Column({ name: 'middle_name', type: 'varchar', length: 100, nullable: true })
  middleName: string | null;

  @Column({ name: 'last_name', type: 'varchar', length: 100 })
  lastName: string;

  @Column({ name: 'contact_number', type: 'varchar', length: 50, nullable: true })
  contactNumber: string | null;

  @Column({ type: 'text', nullable: true })
  address: string | null;

  @Column({ name: 'date_of_birth', type: 'varchar', length: 10, nullable: true })
  dateOfBirth: string | null; // YYYY-MM-DD

  @Column({ type: 'varchar', length: 20, nullable: true })
  sex: string | null;

  @Column({ type: 'varchar', length: 30, default: 'active' })
  status: string;

  @Column({ name: 'branch_id', type: 'int', nullable: true })
  branchId: number; // staff only

  @Column({ name: 'email_verified', default: true })
  emailVerified: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}

@Entity('branches')
export class Branch {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'branch_name', type: 'varchar', length: 150 })
  name: string;

  @Column({ type: 'text' })
  address: string;

  @Column({ name: 'contact_number', type: 'varchar', length: 50 })
  phone: string;

  @Column({ name: 'user_id', type: 'int', nullable: true })
  userId: number | null; // owner

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'user_id' })
  owner?: User | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}

@Entity('services')
export class Service {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ name: 'duration_min', type: 'int', default: 60 })
  durationMin: number;
}

@Entity('email_otps')
export class EmailOtp {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'user_id', type: 'int' })
  userId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @Column({ type: 'varchar', length: 255 })
  email: string;

  @Column({ type: 'varchar', length: 30 })
  purpose: OtpPurpose;

  @Column({ name: 'code_hash', type: 'varchar', length: 255 })
  codeHash: string;

  // ISO date strings for PostgreSQL/sql.js compatibility
  @Column({ name: 'expires_at', type: 'varchar', length: 50 })
  expiresAt: string;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({ default: false })
  used: boolean;

  @Column({ name: 'last_sent_at', type: 'varchar', length: 50 })
  lastSentAt: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}

@Entity('patients')
export class Patient {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column({ name: 'patient_no', type: 'varchar', length: 30 })
  patientNo: string; // e.g. P-000001

  @Column({ name: 'user_id', type: 'int', nullable: true })
  userId: number; // set when the patient has a portal account

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'user_id' })
  user?: User | null;

  @Column({ name: 'branch_id', type: 'int', nullable: true })
  branchId: number;

  @ManyToOne(() => Branch, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'branch_id' })
  branch?: Branch | null;

  @Column({ name: 'first_name', type: 'varchar', length: 100 })
  firstName: string;

  @Column({ name: 'middle_name', type: 'varchar', length: 100, nullable: true })
  middleName: string;

  @Column({ name: 'last_name', type: 'varchar', length: 100 })
  lastName: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  sex: string;

  @Column({ type: 'varchar', length: 10, nullable: true })
  birthday: string; // YYYY-MM-DD

  @Column({ type: 'text', nullable: true })
  address: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  email: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  phone: string;

  @Column({ name: 'blood_type', type: 'varchar', length: 10, nullable: true })
  bloodType: string | null;

  @Column({ type: 'text', nullable: true })
  allergies: string;

  @Column({ name: 'emergency_contact_name', type: 'varchar', length: 150, nullable: true })
  emergencyContactName: string | null;

  @Column({ name: 'emergency_contact_number', type: 'varchar', length: 50, nullable: true })
  emergencyContactNumber: string | null;

  @Column({ name: 'medical_history', type: 'text', nullable: true })
  medicalHistory: string;

  @Column({ name: 'dental_history', type: 'text', nullable: true })
  dentalHistory: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  religion: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  nationality: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  occupation: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  nickname: string | null;

  @Column({ name: 'dental_insurance', type: 'varchar', length: 150, nullable: true })
  dentalInsurance: string | null;

  @Column({ name: 'insurance_effective_date', type: 'varchar', length: 20, nullable: true })
  insuranceEffectiveDate: string | null;

  @Column({ name: 'home_phone', type: 'varchar', length: 50, nullable: true })
  homePhone: string | null;

  @Column({ name: 'office_phone', type: 'varchar', length: 50, nullable: true })
  officePhone: string | null;

  @Column({ name: 'fax_no', type: 'varchar', length: 50, nullable: true })
  faxNo: string | null;

  @Column({ name: 'guardian_name', type: 'varchar', length: 150, nullable: true })
  guardianName: string | null;

  @Column({ name: 'guardian_occupation', type: 'varchar', length: 100, nullable: true })
  guardianOccupation: string | null;

  @Column({ name: 'referred_by', type: 'varchar', length: 150, nullable: true })
  referredBy: string | null;

  @Column({ name: 'consult_reason', type: 'text', nullable: true })
  consultReason: string | null;

  @Column({ name: 'previous_dentist', type: 'varchar', length: 150, nullable: true })
  previousDentist: string | null;

  @Column({ name: 'last_dental_visit', type: 'varchar', length: 30, nullable: true })
  lastDentalVisit: string | null;

  // FDI tooth number -> condition, e.g. { "11": "D", "36": "Co" }
  @Column({ name: 'dental_chart', type: 'simple-json', nullable: true })
  dentalChart: Record<string, string>;

  // Clinical records (PDA template)
  @Column({ type: 'simple-json', nullable: true })
  medical: Record<string, any> | null;

  @Column({ name: 'pda_dental_exam', type: 'simple-json', nullable: true })
  dentalExam: Record<string, any> | null;

  @Column({ name: 'pda_consent_record', type: 'simple-json', nullable: true })
  consent: Record<string, any> | null;

  @Column({ name: 'terms_accepted_at', type: 'varchar', length: 50, nullable: true })
  termsAcceptedAt: string | null;

  @Column({ name: 'policy_version', type: 'varchar', length: 30, nullable: true })
  policyVersion: string | null;

  @Column({ name: 'late_cancellations_count', type: 'int', default: 0 })
  lateCancellationsCount: number;

  @Column({ name: 'no_show_risk_score', type: 'int', default: 25 })
  noShowRiskScore: number;

  @Column({ name: 'is_incomplete', default: false })
  incomplete: boolean; // REQ-21

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}

@Entity('appointments')
@Index('idx_appointments_active_dentist_time', ['dentistId', 'appointmentTime'], {
  unique: true,
  where: "status IN ('scheduled', 'booked', 'confirmed') AND appointment_time IS NOT NULL",
})
@Index('idx_appointments_active_dentist_slot', ['dentistId', 'date', 'startTime'], {
  unique: true,
  where: "status IN ('scheduled', 'booked', 'confirmed')",
})
export class Appointment {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 60 })
  reference: string; // e.g. APT-20261027-0001

  @Column({ name: 'patient_id', type: 'int' })
  patientId: number;

  @ManyToOne(() => Patient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient?: Patient;

  @Column({ name: 'dentist_id', type: 'int' })
  dentistId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'dentist_id' })
  dentist?: User;

  @Column({ name: 'service_id', type: 'int', nullable: true })
  serviceId: number;

  @ManyToOne(() => Service, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'service_id' })
  service?: Service | null;

  @Column({ name: 'branch_id', type: 'int' })
  branchId: number;

  @ManyToOne(() => Branch, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'branch_id' })
  branch?: Branch;

  @Column({ name: 'treatment_note_id', type: 'int', nullable: true })
  treatmentNoteId: number | null;

  @Column({ name: 'appointment_time', type: timestampColType(), nullable: true })
  appointmentTime: Date | string | null;

  @Column({ type: 'varchar', length: 10 })
  date: string; // YYYY-MM-DD

  @Column({ name: 'start_time', type: 'varchar', length: 5 })
  startTime: string; // HH:mm

  @Column({ name: 'end_time', type: 'varchar', length: 5 })
  endTime: string;

  @Column({ name: 'reason_for_visit', type: 'text', nullable: true })
  reasonForVisit: string | null;

  @Column({ type: 'varchar', length: 20, default: 'booked' })
  status: ApptStatus;

  // Unique while the appointment is active, NULL once cancelled -> DB-level
  // protection against double booking (TC-004) that still lets a slot be reused.
  @Index({ unique: true })
  @Column({ name: 'slot_key', type: 'varchar', length: 100, nullable: true })
  slotKey: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string;

  @Column({ name: 'created_by_user_id', type: 'int', nullable: true })
  createdByUserId: number;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by_user_id' })
  createdByUser?: User | null;

  @Column({ name: 'cancelled_at', type: 'varchar', length: 50, nullable: true })
  cancelledAt: string | null;

  @Column({ name: 'reminder_24_sent_at', type: 'varchar', length: 50, nullable: true })
  reminder24SentAt: string | null;

  @Column({ name: 'reminder_48_sent_at', type: 'varchar', length: 50, nullable: true })
  reminder48SentAt: string | null;

  @Column({ name: 'risk_score', type: 'int', default: 25 })
  riskScore: number;

  @Column({ name: 'risk_level', type: 'varchar', length: 20, default: 'low' })
  riskLevel: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}

@Entity('treatment_notes')
export class TreatmentNote {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'patient_id', type: 'int' })
  patientId: number;

  @ManyToOne(() => Patient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient?: Patient;

  @Column({ name: 'dentist_id', type: 'int' })
  dentistId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'dentist_id' })
  dentist?: User;

  @Column({ name: 'appointment_id', type: 'int', nullable: true })
  appointmentId: number;

  @ManyToOne(() => Appointment, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'appointment_id' })
  appointment?: Appointment | null;

  @Column({ type: 'text' })
  diagnosis: string;

  @Column({ name: 'procedure_performed', type: 'text' })
  procedure: string;

  @Column({ name: 'materials_used', type: 'text', nullable: true })
  materials: string;

  @Column({ name: 'next_steps', type: 'text', nullable: true })
  nextSteps: string;

  @CreateDateColumn({ name: 'recorded_at' })
  createdAt: Date;
}

@Entity('dental_chart')
@Index('idx_dental_chart_patient_tooth', ['patientId', 'toothNumber'], { unique: true })
export class DentalChart {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'patient_id', type: 'int' })
  patientId: number;

  @ManyToOne(() => Patient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient?: Patient;

  @Column({ name: 'user_id', type: 'int', nullable: true })
  userId: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'user_id' })
  user?: User | null;

  @Column({ name: 'tooth_number', type: 'int' })
  toothNumber: number; // FDI 2-digit tooth number (11-48, 51-85)

  @Column({ type: 'varchar', length: 100 })
  condition: string;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ name: 'updated_by', type: 'int', nullable: true })
  updatedBy: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'updated_by' })
  updatedByUser?: User | null;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}

@Entity('reminder_log')
export class ReminderLog {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'appointment_id', type: 'int' })
  appointmentId: number;

  @ManyToOne(() => Appointment, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'appointment_id' })
  appointment?: Appointment;

  @Column({ name: 'communication_channel', type: 'varchar', length: 20, default: 'email' })
  communicationChannel: string;

  @Column({ name: 'reminder_type', type: 'varchar', length: 20 })
  reminderType: ReminderType;

  @Column({ type: 'varchar', length: 20 })
  status: ReminderStatus;

  @Column({ name: 'patient_response', type: 'varchar', length: 100, nullable: true })
  patientResponse: string | null;

  @CreateDateColumn({ name: 'sent_at' })
  sentAt: Date;
}

@Entity('mail_log')
export class MailLog {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'template_type', type: 'varchar', length: 30 })
  kind: MailKind;

  @Column({ name: 'appointment_id', type: 'int', nullable: true })
  appointmentId: number | null;

  @ManyToOne(() => Appointment, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'appointment_id' })
  appointment?: Appointment | null;

  @Column({ name: 'patient_id', type: 'int', nullable: true })
  patientId: number | null;

  @ManyToOne(() => Patient, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'patient_id' })
  patient?: Patient | null;

  @Column({ name: 'recipient_email', type: 'varchar', length: 255, nullable: true })
  toEmail: string | null;

  @Column({ type: 'text' })
  subject: string;

  @Column({ type: 'varchar', length: 20 })
  status: MailStatus;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  error: string | null;

  @CreateDateColumn({ name: 'sent_at' })
  createdAt: Date;
}

@Entity('deletion_requests')
export class DeletionRequest {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'patient_id', type: 'int' })
  patientId: number;

  @ManyToOne(() => Patient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient?: Patient;

  @Column({ type: 'text' })
  reason: string;

  @Column({ name: 'additional_requests', type: 'text', nullable: true })
  additionalRequests: string | null;

  @Column({ type: 'varchar', length: 30, default: 'profile_only' })
  scope: DeletionScope;

  @Column({ name: 'include_clinical_records', default: false })
  includeClinicalRecords: boolean;

  @Column({ type: 'varchar', length: 30, default: 'awaiting_otp' })
  status: string;

  // Clinical decision
  @Column({ name: 'clinical_decision', type: 'varchar', length: 20, nullable: true })
  clinicalDecision: string | null;

  @Column({ name: 'reviewed_by', type: 'int', nullable: true })
  reviewedBy: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'reviewed_by' })
  reviewer?: User | null;

  // Affidavit
  @Column({ name: 'affidavit_file_key', type: 'varchar', length: 255, nullable: true })
  affidavitKey: string | null;

  @Column({ name: 'affidavit_name', type: 'varchar', length: 255, nullable: true })
  affidavitName: string | null;

  @Column({ name: 'affidavit_mime', type: 'varchar', length: 100, nullable: true })
  affidavitMime: string | null;

  @Column({ name: 'affidavit_uploaded_at', type: 'varchar', length: 50, nullable: true })
  affidavitUploadedAt: string | null;

  // OTP
  @Column({ name: 'otp_hash', type: 'varchar', length: 255, nullable: true })
  otpHash: string | null;

  @Column({ name: 'otp_expires_at', type: 'varchar', length: 50, nullable: true })
  otpExpiresAt: string | null;

  @Column({ name: 'otp_sent_at', type: 'varchar', length: 50, nullable: true })
  otpSentAt: string | null;

  @Column({ name: 'otp_attempts', type: 'int', default: 0 })
  otpAttempts: number;

  @Column({ name: 'verified_at', type: 'varchar', length: 50, nullable: true })
  verifiedAt: string | null;

  // Execution / Hold
  @Column({ name: 'hold_until', type: 'varchar', length: 50, nullable: true })
  executeAfter: string | null;

  @Column({ name: 'completed_at', type: 'varchar', length: 50, nullable: true })
  completedAt: string | null;

  @Column({ type: 'text', nullable: true })
  outcome: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}

@Entity('audit_log')
export class AuditLog {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 100 })
  action: string;

  @Column({ name: 'patient_id', type: 'int', nullable: true })
  patientId: number | null;

  @ManyToOne(() => Patient, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'patient_id' })
  patient?: Patient | null;

  @Column({ name: 'user_id', type: 'int', nullable: true })
  actorUserId: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'user_id' })
  actorUser?: User | null;

  @Column({ name: 'target_table', type: 'varchar', length: 100, nullable: true })
  targetTable: string | null;

  @Column({ name: 'target_id', type: 'int', nullable: true })
  targetId: number | null;

  @Column({ name: 'ip_address', type: 'varchar', length: 64, nullable: true })
  ipAddress: string | null;

  @Column({ type: 'text', nullable: true })
  detail: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}

export const ALL_ENTITIES = [
  User,
  Branch,
  Service,
  EmailOtp,
  Patient,
  Appointment,
  TreatmentNote,
  DentalChart,
  ReminderLog,
  MailLog,
  DeletionRequest,
  AuditLog,
];
