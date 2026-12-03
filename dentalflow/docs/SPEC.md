# DentalFlow (DCMS) — Technical Blueprint (`SPEC.md`)

> **Authority Rule:** Feature behavior follows SRS v1.1 (11/30/2026). Schema and C4 architecture follow the Project Paper ERD + SRS v1.1 built-system additions.

## 1. User Roles & Permission Matrix

| Capability | Patient | Secretary | Dentist / Owner |
| :--- | :---: | :---: | :---: |
| Register & Log In (JWT, 8h) | Yes | Yes (preset) | Yes (preset) |
| Book / Reschedule / Cancel Own Appointment | Yes | No (views only) | No |
| Process Patient Cancellation (Update Status) | No | Yes | Yes |
| View Daily / Weekly Schedule | Own only | Yes (branch) | Yes (both branches) |
| View No-Show Risk Score & High-Risk Flags | **Never** | Yes | Yes |
| Search & View Patient Records | Own only | Yes | Yes |
| Create / Update Patient Profile & Dental Chart | Own basic | Yes | Yes |
| Record / Edit Clinical Treatment Notes | Read-only | **No** | Yes |
| Download Patient Record / Report (PDF) | No | Yes (reports) | Yes |
| Use AI Chatbot (Clinic Q&A) | No | Yes | Yes |
| Use AI Patient Summary Generator (Draft) | No | No | Yes |
| Request Account Deletion (OTP + 24h Hold) | Yes | No | No |
| Approve / Reject Account Deletion Requests | No | Yes | Yes |

## 2. Core Functional Modules & Acceptance Criteria

### Module F1: Appointment Management (`REQ-01` to `REQ-05`)
- **Online Booking (`UC-03`):** Logged-in patient selects dental service, dentist, date, and available 1-hour slot, reviews details, and confirms.
  - *Acceptance:* Occupied slots are grayed out; server enforces atomic conflict detection (no double-booking for same dentist/date/time); booking confirms in ≤3s; confirmation email sent within 5 minutes.
- **Cancellation & Rescheduling (`REQ-04`, `REQ-05`):** Patient can reschedule/cancel own visit; Secretary can process cancellations.
  - *Acceptance:* Original slot is immediately released and marked available; schedule updates in ≤3s; confirmation email sent within 5 minutes.
  - *Note:* Manual secretary booking and 3-click slot reassignment (`REQ-06`, `REQ-07`) were **withdrawn** in SRS v1.1.

### Module F2: AI Predictive Scheduling & Reminders (`REQ-08` to `REQ-14`)
- **Rule-Based No-Show Risk Score:**
  - Formula: `round((no_shows + 0.5 * late_cancellations + 1) / (finished_visits + late_cancellations + 4) * 100)`
  - Late cancellation = cancelled `< 24 hours` before appointment.
  - New patient with no history = `25` (`Low`).
  - Levels: `Low` (<30), `Medium` (30–49), `High` (≥50).
  - *Acceptance:* Computed in `<200ms`; recalculated on appointment completion, no-show, or late cancellation; visible only to staff; never blocks booking.
- **Automated SMTP Reminders:**
  - Standard reminder sent **24 hours** before visit; additional reminder sent **48 hours** before for `High` risk appointments.
  - *Acceptance:* Includes patient name, date/time (UTC+8), clinic name, and contact number; skips already-confirmed appointments (no duplicates); logs status to `mail_log`/`reminder_log`; flags missing contact info or failed sends on Secretary dashboard.

### Module F3: Patient Records & Dental Chart (`REQ-15` to `REQ-21`, `UC-04`, `UC-05`, `UC-08`)
- **Search & Retrieval:** Search by full name, partial name, or unique Patient ID.
  - *Acceptance:* Returns ranked matches in ≤5s; expands to show sex, birthday, and age to prevent same-name mix-ups; full profile loads in ≤5s.
- **Profile & Dental Chart:** Create/update personal info, allergies, medical/dental history, PDA consent/exam fields, and FDI two-digit tooth numbering dental chart.
  - *Acceptance:* Unique patient ID generated; auto-saves with timestamp; flags possible duplicate profiles on creation; supports "Incomplete Profile" flag; PDF export available for BIR compliance (`REQ-38`).

### Module F4: Consultation & Treatment Notes (`REQ-27` to `REQ-32`, `UC-07`, `UC-09`)
- **Treatment Notes:** Dentist encodes diagnosis, procedure performed, materials used, and next steps.
  - *Acceptance:* Auto-timestamped and linked to `patient_id` (and `appointment_id`); never overwrites prior notes; displayed in reverse chronological order; blocks empty submissions.
- **Schedule Views:** Dashboard displays today's time-sorted schedule upon login with Daily/Weekly toggle and visual High-Risk indicators.

### Module F5: AI Assistant (Planned — Gemini API) (`REQ-22` to `REQ-26`, `UC-06`)
- **Staff AI Chatbot:** Answers clinic procedure/booking rule questions from reference text. Never gives diagnoses/prescriptions; receives zero patient PII. Reply ≤5s.
- **Patient Summary Generator (Dentist-only):** Generates ≤200-word draft summary from visit history, medical history, and dental chart. Strips name, email, phone, and address before calling Gemini. Labeled "AI-generated" and requires dentist review/acceptance. Reply ≤10s.
- **Clinic Reports:** On-demand metrics (no-show count, attendance rate) exportable to PDF.

### Module F6: Account Deletion & RA 10173 Compliance (`UC-10`, `REQ-37`)
- Patient selects scope: **Profile Only** or **Profile + Clinical Records**.
- Requires 6-digit email OTP (valid 10 min, max 5 attempts, 60s resend cooldown).
- If deleting clinical records: requires signed affidavit upload (`PDF`, `JPG`, or `PNG`, max `3 MB`) stored in private Supabase Storage bucket.
- Enters **24-hour hold**; scans upcoming appointments.
- Secretary approves/rejects on dashboard ("Approve" disabled for clinical record deletion until affidavit is attached).
- On approval: personal fields cleared; clinical fields cleared only if approved; confirmation email sent; every step logged to `audit_log`.

## 3. Database Schema (Supabase PostgreSQL)

| Table | Key Columns & Relationships |
| :--- | :--- |
| `user` | `id` (PK), `first_name`, `middle_name`, `last_name`, `email` (UNIQUE), `contact_number`, `address`, `date_of_birth`, `sex`, `status`, `hashed_password`, `user_type` (`patient`\|`secretary`\|`dentist`), `created_at`, `updated_at` |
| `branch` | `id` (PK), `branch_name`, `address`, `contact_number`, `user_id` (FK → `user.id`, owner), `created_at`, `updated_at` |
| `patient` | `id` (PK), `user_id` (FK → `user.id`), `branch_id` (FK → `branch.id`), `blood_type`, `allergies`, `emergency_contact_name`, `emergency_contact_number`, `medical_history`, `dental_history`, `pda_consent_record`, `pda_dental_exam`, `terms_accepted_at`, `policy_version`, `late_cancellations_count`, `no_show_risk_score` (default 25), `is_incomplete` (bool) |
| `appointment` | `id` (PK), `patient_id` (FK → `patient.id`), `branch_id` (FK → `branch.id`), `dentist_id` (FK → `user.id`), `treatment_note_id` (nullable FK), `appointment_time` (TIMESTAMPTZ), `reason_for_visit`, `status` (`scheduled`\|`confirmed`\|`completed`\|`cancelled`\|`no_show`), `created_at`, `updated_at` — **Unique partial index on `(dentist_id, appointment_time)` where `status IN ('scheduled', 'confirmed')`** |
| `treatment_note` | `id` (PK), `patient_id` (FK → `patient.id`), `appointment_id` (nullable FK), `dentist_id` (FK → `user.id`), `diagnosis`, `procedure_performed`, `materials_used`, `next_steps`, `recorded_at` |
| `dental_chart` | `id` (PK), `patient_id` (FK → `patient.id`), `user_id` (FK → `user.id`), `tooth_number` (FDI 2-digit INT), `condition`, `notes`, `updated_by`, `updated_at` |
| `reminder_log` | `id` (PK), `appointment_id` (FK → `appointment.id`), `communication_channel` (`email`), `reminder_type` (`24h`\|`48h`\|`confirmation`), `status` (`sent`\|`failed`), `patient_response`, `sent_at` |
| `mail_log` | `id` (PK), `recipient_email`, `subject`, `template_type`, `status`, `error_message`, `sent_at` |
| `deletion_requests` | `id` (PK), `patient_id` (FK → `patient.id`), `reason`, `scope` (`profile_only`\|`profile_and_records`), `otp_hash`, `otp_expires_at`, `otp_attempts`, `hold_until` (24h), `affidavit_file_key`, `affidavit_uploaded_at`, `status` (`pending_otp`\|`on_hold`\|`approved`\|`rejected`), `reviewed_by` (FK → `user.id`), `created_at` |
| `audit_log` | `id` (PK), `user_id` (FK → `user.id`), `action`, `target_table`, `target_id`, `ip_address`, `created_at` |

## 4. External Integrations & API Flows
1. **Auth Flow:** `POST /auth/register` → validate password rules → bcrypt hash → insert `user` + `patient` → return 201. `POST /auth/login` → verify bcrypt → return 8h JWT with `sub`, `user_type`, `branch_id`.
2. **SMTP Flow:** Nest.js `NotificationService` uses Nodemailer (Gmail SMTP, port 587). Triggered on booking, reschedule, OTP, deletion decision, and daily Vercel Cron (`GET /cron/reminders` secured by `CRON_SECRET`). All attempts logged to `mail_log` and `reminder_log`.
3. **Gemini AI Flow:** Nest.js `AiService` checks role guard → strips PII (for summaries) → calls `@google/genai` with `GEMINI_API_KEY` → logs metadata to `audit_log` → returns text or graceful fallback error.
4. **PDF Export Flow:** Nest.js `PdfService` compiles patient/report JSON → calls external PDF generator (or server-side PDF adapter) → streams `application/pdf` to authorized staff.