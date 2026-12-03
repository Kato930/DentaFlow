-- DentalFlow (DCMS) — Initial Supabase PostgreSQL Schema Migration
-- Aligns all 10 core tables in docs/SPEC.md (plus services & email_otps support tables)
-- with the Nest.js TypeORM entities in src/entities.ts.

BEGIN;

-- 1. users (SPEC.md: user)
CREATE TABLE IF NOT EXISTS users (
  id              SERIAL PRIMARY KEY,
  email           VARCHAR(255) NOT NULL UNIQUE,
  hashed_password TEXT NOT NULL,
  user_type       VARCHAR(20) NOT NULL CHECK (user_type IN ('patient', 'secretary', 'dentist')),
  first_name      VARCHAR(100) NOT NULL,
  middle_name     VARCHAR(100),
  last_name       VARCHAR(100) NOT NULL,
  contact_number  VARCHAR(50),
  address         TEXT,
  date_of_birth   VARCHAR(10),
  sex             VARCHAR(20),
  status          VARCHAR(30) NOT NULL DEFAULT 'active',
  branch_id       INTEGER,
  email_verified  BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. branches (SPEC.md: branch)
CREATE TABLE IF NOT EXISTS branches (
  id              SERIAL PRIMARY KEY,
  branch_name     VARCHAR(150) NOT NULL,
  address         TEXT NOT NULL,
  contact_number  VARCHAR(50) NOT NULL,
  user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Support table: services (used by appointment booking)
CREATE TABLE IF NOT EXISTS services (
  id              SERIAL PRIMARY KEY,
  name            VARCHAR(150) NOT NULL,
  duration_min    INTEGER NOT NULL DEFAULT 60
);

-- Support table: email_otps (registration, change/reset password OTPs)
CREATE TABLE IF NOT EXISTS email_otps (
  id              SERIAL PRIMARY KEY,
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email           VARCHAR(255) NOT NULL,
  purpose         VARCHAR(30) NOT NULL CHECK (purpose IN ('registration', 'change_password', 'reset_password')),
  code_hash       VARCHAR(255) NOT NULL,
  expires_at      VARCHAR(50) NOT NULL,
  attempts        INTEGER NOT NULL DEFAULT 0,
  used            BOOLEAN NOT NULL DEFAULT FALSE,
  last_sent_at    VARCHAR(50) NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. patients (SPEC.md: patient)
CREATE TABLE IF NOT EXISTS patients (
  id                        SERIAL PRIMARY KEY,
  patient_no                VARCHAR(30) NOT NULL UNIQUE,
  user_id                   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  branch_id                 INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  first_name                VARCHAR(100) NOT NULL,
  middle_name               VARCHAR(100),
  last_name                 VARCHAR(100) NOT NULL,
  sex                       VARCHAR(20),
  birthday                  VARCHAR(10),
  address                   TEXT,
  email                     VARCHAR(255),
  phone                     VARCHAR(50),
  blood_type                VARCHAR(10),
  allergies                 TEXT,
  emergency_contact_name    VARCHAR(150),
  emergency_contact_number  VARCHAR(50),
  medical_history           TEXT,
  dental_history            TEXT,
  religion                  VARCHAR(100),
  nationality               VARCHAR(100),
  occupation                VARCHAR(100),
  nickname                  VARCHAR(100),
  dental_insurance          VARCHAR(150),
  insurance_effective_date  VARCHAR(20),
  home_phone                VARCHAR(50),
  office_phone              VARCHAR(50),
  fax_no                    VARCHAR(50),
  guardian_name             VARCHAR(150),
  guardian_occupation       VARCHAR(100),
  referred_by               VARCHAR(150),
  consult_reason            TEXT,
  previous_dentist          VARCHAR(150),
  last_dental_visit         VARCHAR(30),
  dental_chart              TEXT,
  medical                   TEXT,
  pda_dental_exam           TEXT,
  pda_consent_record        TEXT,
  terms_accepted_at         VARCHAR(50),
  policy_version            VARCHAR(30),
  late_cancellations_count  INTEGER NOT NULL DEFAULT 0,
  no_show_risk_score        INTEGER NOT NULL DEFAULT 25,
  is_incomplete             BOOLEAN NOT NULL DEFAULT FALSE,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. appointments (SPEC.md: appointment)
CREATE TABLE IF NOT EXISTS appointments (
  id                  SERIAL PRIMARY KEY,
  reference           VARCHAR(60) NOT NULL UNIQUE,
  patient_id          INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  dentist_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  service_id          INTEGER REFERENCES services(id) ON DELETE SET NULL,
  branch_id           INTEGER NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  treatment_note_id   INTEGER,
  appointment_time    TIMESTAMPTZ,
  date                VARCHAR(10) NOT NULL,
  start_time          VARCHAR(5) NOT NULL,
  end_time            VARCHAR(5) NOT NULL,
  reason_for_visit    TEXT,
  status              VARCHAR(20) NOT NULL DEFAULT 'booked'
                        CHECK (status IN ('scheduled', 'booked', 'confirmed', 'completed', 'cancelled', 'no_show')),
  slot_key            VARCHAR(100) UNIQUE,
  notes               TEXT,
  created_by_user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  cancelled_at        VARCHAR(50),
  reminder_24_sent_at VARCHAR(50),
  reminder_48_sent_at VARCHAR(50),
  risk_score          INTEGER NOT NULL DEFAULT 25,
  risk_level          VARCHAR(20) NOT NULL DEFAULT 'low',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- DB-level double-booking prevention (SPEC.md + active slot guard)
CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_active_dentist_time
  ON appointments (dentist_id, appointment_time)
  WHERE status IN ('scheduled', 'booked', 'confirmed') AND appointment_time IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_active_dentist_slot
  ON appointments (dentist_id, date, start_time)
  WHERE status IN ('scheduled', 'booked', 'confirmed');

CREATE INDEX IF NOT EXISTS idx_appointments_branch_date
  ON appointments (branch_id, date, start_time);

-- 5. treatment_notes (SPEC.md: treatment_note)
CREATE TABLE IF NOT EXISTS treatment_notes (
  id                  SERIAL PRIMARY KEY,
  patient_id          INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  dentist_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  appointment_id      INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
  diagnosis           TEXT NOT NULL,
  procedure_performed TEXT NOT NULL,
  materials_used      TEXT,
  next_steps          TEXT,
  recorded_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE appointments
  DROP CONSTRAINT IF EXISTS fk_appointments_treatment_note;
ALTER TABLE appointments
  ADD CONSTRAINT fk_appointments_treatment_note
  FOREIGN KEY (treatment_note_id) REFERENCES treatment_notes(id) ON DELETE SET NULL;

-- 6. dental_chart (SPEC.md: dental_chart, FDI two-digit tooth numbering)
CREATE TABLE IF NOT EXISTS dental_chart (
  id           SERIAL PRIMARY KEY,
  patient_id   INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  tooth_number INTEGER NOT NULL CHECK (tooth_number BETWEEN 11 AND 85),
  condition    VARCHAR(100) NOT NULL,
  notes        TEXT,
  updated_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_dental_chart_patient_tooth
  ON dental_chart (patient_id, tooth_number);

-- 7. reminder_log (SPEC.md: reminder_log)
CREATE TABLE IF NOT EXISTS reminder_log (
  id                    SERIAL PRIMARY KEY,
  appointment_id        INTEGER NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  communication_channel VARCHAR(20) NOT NULL DEFAULT 'email',
  reminder_type         VARCHAR(20) NOT NULL CHECK (reminder_type IN ('24h', '48h', 'confirmation')),
  status                VARCHAR(20) NOT NULL CHECK (status IN ('sent', 'failed')),
  patient_response      VARCHAR(100),
  sent_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. mail_log (SPEC.md: mail_log)
CREATE TABLE IF NOT EXISTS mail_log (
  id              SERIAL PRIMARY KEY,
  template_type   VARCHAR(30) NOT NULL,
  appointment_id  INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
  patient_id      INTEGER REFERENCES patients(id) ON DELETE SET NULL,
  recipient_email VARCHAR(255),
  subject         TEXT NOT NULL,
  status          VARCHAR(20) NOT NULL,
  error_message   TEXT,
  sent_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. deletion_requests (SPEC.md: deletion_requests)
CREATE TABLE IF NOT EXISTS deletion_requests (
  id                       SERIAL PRIMARY KEY,
  patient_id               INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  reason                   TEXT NOT NULL,
  additional_requests      TEXT,
  scope                    VARCHAR(30) NOT NULL DEFAULT 'profile_only'
                             CHECK (scope IN ('profile_only', 'profile_and_records')),
  include_clinical_records BOOLEAN NOT NULL DEFAULT FALSE,
  status                   VARCHAR(30) NOT NULL DEFAULT 'awaiting_otp',
  clinical_decision        VARCHAR(20),
  reviewed_by              INTEGER REFERENCES users(id) ON DELETE SET NULL,
  affidavit_file_key       VARCHAR(255),
  affidavit_name           VARCHAR(255),
  affidavit_mime           VARCHAR(100),
  affidavit_uploaded_at    VARCHAR(50),
  otp_hash                 VARCHAR(255),
  otp_expires_at           VARCHAR(50),
  otp_sent_at              VARCHAR(50),
  otp_attempts             INTEGER NOT NULL DEFAULT 0,
  verified_at              VARCHAR(50),
  hold_until               VARCHAR(50),
  completed_at             VARCHAR(50),
  outcome                  TEXT,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. audit_log (SPEC.md: audit_log, RA 10173 audit trail)
CREATE TABLE IF NOT EXISTS audit_log (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  patient_id   INTEGER REFERENCES patients(id) ON DELETE SET NULL,
  action       VARCHAR(100) NOT NULL,
  target_table VARCHAR(100),
  target_id    INTEGER,
  ip_address   VARCHAR(64),
  detail       TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_log_patient_created
  ON audit_log (patient_id, created_at DESC);

COMMIT;
