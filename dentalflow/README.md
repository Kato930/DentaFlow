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
   "No contact info". Click **Assign patient** on the open slot -> pick someone: reassigned in 3 clicks.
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
npm run smoke                  # in another: 37 end-to-end checks mapped to the paper's test cases
```

## What's in phase 1

- **Patient:** register (UC-01, password rules), log in (UC-02), book with review/confirm/change/cancel (UC-03),
  my appointments (reschedule/cancel), profile + treatment history, account-deletion request (UC-10, simplified).
- **Secretary:** dashboard (today, open cancelled slots, "No Contact Info" follow-up list, pending deletions),
  daily/weekly schedule, confirm/cancel/reschedule/done/no-show, reassign a freed slot, book for a patient,
  patient search, new patient with duplicate detection, edit profile + dental chart (UC-08).
- **Dentist:** daily/weekly schedule (own patients), patient record view (UC-05), record treatment notes (UC-07,
  timestamped, newest first).
- Double-booking is blocked in the database itself (unique slot key), role-based access returns 403 (TC-016).

## Deferred to later phases

AI chatbot (UC-06), no-show risk scoring + 24h/48h SMTP reminders, PDF export (UC-04 download), OTP email flow
for account deletion.

## SMTP as of currently is gmail smtp

