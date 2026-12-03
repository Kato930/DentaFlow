# DentalFlow — Phase 1: Patient, Secretary & Dentist portals

React (Vite) frontend + Nest.js REST API + PostgreSQL (Supabase). Built from the SSYSADD paper
(UC-01…UC-10, product backlog, test cases TC-001…TC-031).

## Run locally (no setup needed)

```bash
# terminal 1 – API on http://localhost:3000/api
cd backend && npm install && npm start run:dev

# terminal 2 – web app on http://localhost:5173
cd frontend && npm install && npm run dev
```

Without `DATABASE_URL` the API uses a local file database (`backend/dentalflow.sqlite`, via sql.js) and
seeds demo data on first start.

| Role      | Email                       | Password       |
|-----------|-----------------------------|----------------|
| Patient   | patient@dentalflow.test     | Patient#123    |
| Secretary | secretary@dentalflow.test   | Secretary#123  |
| Dentist   | dentist1@dentalflow.test    | Dentist#123    |

## Use Supabase / production

Set environment variables on the API (see `backend/.env.example`):
`DATABASE_URL` (Supabase Postgres connection string), `JWT_SECRET` (long random string).
Frontend: set `VITE_API_URL` to the deployed API base, e.g. `https://your-api.vercel.app/api`.
Tables are created automatically (`synchronize`); switch to migrations before real patient data (RA 10173).

## Deploy as a web app (Vercel + Supabase, both free tiers)

Two Vercel projects from the same GitHub repo: the API (`backend`) and the website (`frontend`).

1. Push `dentalflow/` to a GitHub repository.
2. **Supabase:** create a project, copy the *Session pooler* connection string (Connect > URI).
3. **Vercel > Add New > Project > import the repo**, set **Root Directory = `backend`**. Add env vars:
   `DATABASE_URL`, `JWT_SECRET` (24+ random chars), `SEED_DEMO=true` (first deploy only). Deploy.
   Test: open `https://<api-project>.vercel.app/api/branches` — a `401 Please log in` JSON means the API is alive.
4. **Vercel > Add New > Project > same repo**, set **Root Directory = `frontend`**. Add env var
   `VITE_API_URL=https://<api-project>.vercel.app/api`. Deploy. This URL is your web app.
5. Back in the API project add `CORS_ORIGIN=https://<web-project>.vercel.app`, remove `SEED_DEMO`,
   set `DB_SYNC=false`, then redeploy the API.
6. Delete or change the demo accounts (their passwords are in this README) before using real patient data.

Any later `git push` redeploys automatically.

## Backend layout

```
backend/src/
  app.module.ts        wires everything together
  auth.ts, patients.ts, appointments.ts   phase 1 (service + controller in one file)
  entities.ts, common.ts, seed.ts, demo-seed.ts
  mail/        mail.module.ts, mail.service.ts (SMTP send + log), mail.templates.ts, mail.controller.ts (/api/mail/status, /api/mail/test)
  risk/        risk.module.ts, risk.service.ts (no-show score)
  reminders/   reminders.module.ts, reminders.service.ts (24h/48h job), notify.service.ts (builds the emails), reminders.controller.ts
  deletion/    deletion.module.ts, deletion.service.ts (OTP + 24h hold + deletion), deletion.controller.ts
```
New features go in their own folder with a `<name>.module.ts`, `<name>.service.ts` and `<name>.controller.ts`.

### Patient record on the PDA template

The patient record follows the clinic's own paper template, the Philippine Dental Association Dental Chart, in tabs:
- **Patient information:** the Patient Information Record and dental history (page 1). The secretary edits it from *Edit profile*.
- **Medical history:** physician, the yes/no questions, allergies, women-only questions, blood type and pressure, and the conditions checklist (page 1). Secretary and dentist can fill it in.
- **Informed consent:** records that each of the 10 paragraphs was initialed and the form signed by the patient or guardian and the dentist (page 2). The signed paper form stays in the file.
- **Dental chart:** the intraoral examination (page 3): permanent teeth 11-48 and temporary teeth 51-85, the PDA legend codes (✓ D M MO Im Sp Rf Un, Am Co JC Ab Att P In Imp S Rm, X XO), X-ray taken, periodontal screening, occlusion, appliances and TMD. Secretary and dentist can fill it in.

The server accepts only values that appear on the template (`backend/src/records/pda.ts`). Deleting an account clears the personal fields; the clinical sections are removed only when the clinic approved deleting dental records.

### Terms and Conditions and Privacy Policy

One document with two parts. The login page has a link to it (`/terms`). The sign-up form has an "I agree to the Terms and Conditions and Privacy Policy" tick box whose highlighted text opens the same text in a pop-up; **Sign up** stays disabled until it is ticked, and the server refuses a registration without it. The acceptance date and policy version are saved on the patient record.

**Before going live:** open `frontend/src/policy.tsx`, replace the bracketed clinic details (address, data protection officer, email, phone), and have the wording reviewed by the clinic's data protection officer. Change `POLICY_VERSION` whenever the text changes.

### Deletion scope and the affidavit

The patient chooses what to delete:
- **Account and personal details only** - the email OTP is enough. No upload.
- **Account and dental records** - the patient must also attach a signed affidavit of deletion (PDF, JPG or PNG, up to 3 MB). The secretary can open it from the Deletion requests card, and the Approve button stays disabled until one is attached. The file is kept as proof (audit log records which affidavit approval relied on).

Files go to a **private** Supabase Storage bucket (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BUCKET=affidavits`; see `.env.example`). With `SUPABASE_URL` empty they are saved to `backend/uploads` (git-ignored) for local testing. On Vercel, Supabase is required.

## Email (SMTP), reminders and no-show risk

What it does:
- **Booking confirmation** email right after a booking or a change, saying how often the patient will be reminded (REQ-03).
- **No-show risk score** (0 to 100) per appointment, from the patient's own history: completed visits, no-shows and late
  cancellations (less than 24 hours before). New patients get a neutral 25 (REQ-08, REQ-14). 50+ is **high**, 30+ is **medium**.
  The secretary and dentist see the flag on the schedule and the dashboard; patients never see it (REQ-09, REQ-31).
- **Reminders:** 24 hours before every appointment, plus an extra one 48 hours before for high-risk appointments (REQ-10, REQ-11).
  The message has the patient's name, date, time and the branch phone number (REQ-12). Each reminder is sent once.
- the "Reminded, not confirmed yet" (patients press **Confirm attendance** in their
  account) and "No contact info" lists so the secretary can call them (REQ-13).
- **Slot-open alert:** when a future slot is cancelled, the branch secretaries get an email (REQ-07).
- A mail problem never blocks booking. Failed reminders are retried on the next run.

Set up (in `backend/.env`, see `.env`):

```
SMTP_HOST=smtp.gmail.com        # or Brevo, Mailtrap, any SMTP server
SMTP_PORT= 465
SMTP_USER=yourclinic@gmail.com
SMTP_PASS=<Gmail app password>   # Google Account > Security > 2-Step Verification > App passwords
MAIL_FROM=DentaFlow Dental Clinic <yourclinic@gmail.com>
```

With `SMTP_HOST` empty nothing is sent: each email is printed in the API console and recorded as "logged" in the mail_log table,
so you can demo without an email account.

When do reminders run?
- **Local / always-on server:** automatically every 15 minutes (`REMINDER_INTERVAL_MIN`). The secretary can also press
  **Send due reminders now** on the dashboard.
- **Vercel:** `backend/vercel.json` has a daily cron (01:00 UTC = 9:00 Manila) that calls `/api/jobs/reminders`.
  Add the env var `CRON_SECRET` (long random string; Vercel sends it automatically) and, because it runs once a day on the free
  plan, `REMINDER_SLACK_HOURS=8`. For hourly checks use a free pinger such as cron-job.org:
  `GET https://<api>.vercel.app/api/jobs/reminders` with the header `Authorization: Bearer <CRON_SECRET>`, and leave the slack empty.

Test it (uses a throw-away database and a local SMTP server, no account needed): `cd backend && npm run mailcheck`.

## Account deletion with OTP (UC-10)

Patient profile > Privacy > **Delete patient account**:
1. The patient fills the form (reason, optional request to delete clinical records) and we email a **6-digit code** to the account
   address. The code expires in 10 minutes, allows 5 tries, and "Resend code" is limited to once a minute.
2. A correct code starts a **24-hour hold** (`DELETION_HOLD_HOURS`). The patient is told to stop using the account and can cancel
   until the hold ends. The request then shows on the secretary dashboard.
3. When the hold ends (the reminder job runs it), the patient gets a "going ahead" email, then: future appointments are released, the
   login and personal details (name, birthday, address, phone, email) are removed. **Clinical records** (treatment notes, dental chart,
   history) are **kept without a name**, as clinics must, unless the patient asked for them to be deleted **and the secretary
   approves** on the dashboard.
4. Every step is written to the `audit_log` table.

In production the code can only be sent when SMTP is set up. Without SMTP (local demo) the code is printed in the API console.

## Demo mode (presentation data)

```bash
cd backend
npm start            # first run only: creates the base accounts, then stop it (Ctrl+C)
npm run seed:demo    # adds patients, today's schedule, a cancelled slot, no-show, treatment notes
npm start            # start the API again, then run the frontend (npm run dev in /frontend)
```

Order matters on the local file database: run `seed:demo` while the API is **stopped**. On Supabase this
doesn't matter (set `DATABASE_URL` in `backend/.env` and run `npm run seed:demo` any time; the base accounts
must exist, so deploy once with `SEED_DEMO=true` first). Run it again with `-- --force` to add another set.
Dates are relative to today, so re-seed before each presentation.

Suggested flow (about 5 minutes):
1. **Patient** (`patient@dentalflow.test`): Book -> pick service, date, time -> Review -> Confirm. My appointments -> Reschedule.
2. **Secretary**: Dashboard shows today's count, the open slot tomorrow (Carlo Mendoza cancelled) and Noel Bautista in
   "No contact info". The secretary does not book for patients: patients book themselves.
   Schedule -> toggle Daily/Weekly -> Confirm / Cancel / No-show. Patients -> New patient (try an existing name to see
   duplicate detection) -> open Maria Santos -> change the dental chart -> Update dental record.
3. **Dentist** (`dentist1@dentalflow.test`): My schedule -> Patient records -> Maria Santos -> **Add note**; notes are
   timestamped, newest first.
4. **Double booking:** open the same slot in two browser tabs and confirm in both; the second is refused.

Note: if you present in the evening, today's slots are already in the past, so the "next appointments" list is empty.
The open slot and tomorrow's schedule still work.

## Tests

```bash
cd backend && npm start        # in one terminal
npm run smoke                  # in another: 71 end-to-end checks mapped to the paper's test cases
npm run mailcheck              # 44 checks: email, reminders, risk, account deletion (own database, local SMTP)
# if your backend/.env has SMTP set, start the API for `npm run smoke` with SMTP_HOST empty (SMTP_HOST= npm start)
```

## What's in phase 1

- **Patient:** register (UC-01, password rules), log in (UC-02), book with review/confirm/change/cancel (UC-03),
  my appointments (reschedule/cancel), profile + treatment history, account deletion with email OTP (UC-10, see below).
- **Secretary:** dashboard (today, open cancelled slots, "No Contact Info" follow-up list, pending deletions),
  daily/weekly schedule, confirm/cancel/reschedule/done/no-show, no booking on behalf of patients,
  patient search, new patient with duplicate detection, edit profile + dental chart (UC-08).
- **Dentist:** daily/weekly schedule (own patients), patient record view (UC-05), record treatment notes (UC-07,
  timestamped, newest first).
- **Email phase:** SMTP confirmations and reminders, no-show risk flags, email log, slot-open alerts (see above).
- Double-booking is blocked in the database itself (unique slot key), role-based access returns 403 (TC-016).

## Deferred to later phases

AI chatbot (UC-06), no-show risk scoring + 24h/48h SMTP reminders, PDF export (UC-04 download), OTP email flow
for account deletion.

## SMTP as of currently is gmail smtp

AI chatbot (UC-06, Gemini) and PDF export (UC-04 download).
