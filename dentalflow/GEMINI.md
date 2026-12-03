# DentalFlow (DCMS) — Antigravity Workspace Rules

## 1. Project Summary & Objective
DentalFlow is a web-based, AI-assisted Dental Clinic Management System built for a two-branch independent dental practice in the Philippines. It replaces paper records and manual logbooks with centralized digital patient records, real-time appointment scheduling with rule-based no-show risk scoring, automated SMTP email reminders, and staff-only Gemini AI assistance. Both branches share a single Supabase PostgreSQL database with strict branch tagging and RA 10173 (Data Privacy Act) access controls.

## 2. Confirmed Tech Stack & Architecture Constraints
- **Frontend:** React + Vite web application (responsive for clinic desktops and patient mobile browsers).
- **Backend:** Nest.js REST API (modular: `auth`, `appointments`, `patients`, `notes`, `ai`, `notifications`, `deletion`).
- **Database & Storage:** PostgreSQL on Supabase (single instance, records tagged by `branch_id`) + Supabase Storage private bucket for signed deletion affidavits.
- **Hosting & Cron:** Vercel (Free Tier) for both React frontend and Nest.js serverless API; Vercel Cron (daily) for scheduled reminders/holds (with local timer fallback in dev).
- **External Integrations (Backend-Only):**
  - **Email:** Gmail SMTP via Nodemailer (port 587, app password). Every outbound email must be logged to `mail_log`.
  - **AI:** Google Gemini API (server-side only; never expose API keys to the browser).
  - **PDF Export:** External PDF generator service (or server-side PDF adapter) for patient records, prescriptions, and BIR-compliant exports.
- **Strict Boundary Rule:** The React frontend communicates **only** with the Nest.js REST API over HTTPS using JSON + JWT (`Authorization: Bearer <token>`). The frontend must **never** query Supabase, SMTP, or Gemini directly.

## 3. Environment Variables & Secrets
- **Frontend (`VITE_` prefix only):** `VITE_API_BASE_URL` (no secrets, no DB URLs, no AI keys).
- **Backend (Server-only, never `VITE_`):** `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_AFFIDAVIT_BUCKET`, `JWT_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `GEMINI_API_KEY`, `PDF_GENERATOR_URL`.
- Never hardcode credentials, tokens, or connection strings.

## 4. Coding Invariants
- **Authentication & RBAC:** bcrypt password hashing; 8-hour signed JWT; Nest.js Role Guard on every protected route (`patient`, `secretary`, `dentist`). Patients may only read/modify their own records.
- **Password Policy (Server-Enforced):** Minimum 8 characters, at least 1 uppercase letter, 1 number, and 1 special character.
- **Concurrency & Scheduling:** Prevent double-booking for the same dentist, date, and time at both API and DB constraint levels. Changes must reflect in UI within 3 seconds without full page reload.
- **Auditability (RA 10173):** Log all reads/writes of patient records, account deletion steps, and AI calls (timestamp, `user_id`, feature name—never full AI prompt/response text) to `audit_log`.
- **AI Privacy & Safety:** Strip patient name, email, phone, and address before calling Gemini for patient summaries. AI never issues diagnoses/prescriptions and never overrides staff decisions. If Gemini is unreachable, degrade gracefully without breaking core workflows.
- **Timezone & Dates:** All dates in `YYYY-MM-DD`; all clinic times in Philippine Time (`UTC+8`).
- **UI/UX:** Plain-language error messages stating what to do next; mark required fields; all views must load within 5 seconds.

## 5. Mandatory Agent Workflow (Explore → Plan → Execute → Verify)
For every task:
1. **Explore:** Inspect existing files, schemas, and routes before proposing changes.
2. **Plan:** Output a concise implementation plan listing files to create/modify and edge cases handled. Wait for approval if destructive.
3. **Execute:** Implement cleanly within the assigned module without breaking unrelated modules.
4. **Verify:** Run build, lint, and type checks before reporting completion:
   - Frontend: `npm run build` (and `npm run lint` if configured)
   - Backend: `npm run build` (and `npm run test` if configured)

## 6. Brand & UI Design System (Gentle IT Innovation Aesthetic)
All frontend screens must follow the visual identity of `Gentle IT Innovation Logo.png`:
- **Color Palette:**
  - Primary Navy (headings, primary text, sidebar/nav accents): `#0A2558`
  - Brand Teal (secondary headers, active states, links): `#0E7C86`
  - Tech Cyan / Aqua (AI assistant accents, highlights, hover states, focus rings): `#1EC8D8`
  - Primary Gradient (hero accents, AI badges, primary CTAs): `linear-gradient(135deg, #0A2558 0%, #0E7C86 55%, #1EC8D8 100%)`
  - Surface & Background: Crisp white (`#FFFFFF`) cards on a very light cool-slate canvas (`#F4F8FA`) with subtle `#E2EEF2` borders.
  - Semantic Status Colors: High-Risk / Danger `#DC2626` (soft `#FEF2F2` badge), Medium-Risk / Warning `#D97706` (soft `#FFFBEB` badge), Confirmed / Active `#059669` (soft `#ECFDF5` badge).
- **Typography:** Clean geometric sans-serif (e.g., `Plus Jakarta Sans` or `Inter`), bold navy headings, subtle uppercase wide-tracked labels (`letter-spacing: 0.08em`) echoing the logo's typography.
- **Visual Style:** Modern clinical-tech minimalism—generous whitespace, soft rounded corners (`12px` cards, `8px` inputs/buttons), subtle shadows, and clean circuit/node-inspired accents only for AI features (No-Show Risk badges, Gemini Assistant).
- **Logo Usage:** Display `Gentle IT Innovation Logo.png` in the login/register header and sidebar/navbar branding.