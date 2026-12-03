import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLogService } from '../audit/audit.service';
import { AuthUser } from '../common';
import { Appointment, DentalChart, Patient, TreatmentNote } from '../entities';
import { NotesService } from '../notes/notes.service';
import { PatientsService } from '../patients/patients.service';

export const CLINIC_REFERENCE_TEXT = `
DentaFlow Dental Clinic — Operational Reference Guide (Philippines, UTC+8)
1. Clinic Hours & Schedule:
   - Open Monday to Saturday, 9:00 AM to 5:00 PM (Philippine Time, UTC+8).
   - Lunch break: 12:00 PM to 1:00 PM (no appointments booked during lunch).
   - Closed on Sundays.
   - Standard appointment slot duration: 1 hour (60 minutes).
2. Branches:
   - Branch 1 - Main Clinic: Main St., Dasmariñas, Cavite (0917-000-0001).
   - Branch 2 - Satellite Clinic: Second Ave., Dasmariñas, Cavite (0917-000-0002).
3. Services Offered:
   - Dental Consultation, Oral Prophylaxis (Cleaning), Tooth Extraction, Dental Filling, Braces Adjustment.
4. Booking, Rescheduling & Cancellation Rules (SRS v1.1):
   - Patients book, reschedule, and cancel their own appointments online through the Patient Portal.
   - Secretaries manage schedules and process cancellations/status updates, but never book appointments on behalf of patients.
   - Double-booking for the same dentist, date, and time is prevented atomically at both API and database levels.
   - Cancelling or rescheduling immediately frees the original time slot for other patients.
   - Cancellations made less than 24 hours before the scheduled appointment count as late cancellations.
5. No-Show Risk Scoring & Automated Reminders:
   - Rule-based no-show risk score (staff-only, never shown to patients, never blocks booking):
     round((no_shows + 0.5 * late_cancellations + 1) / (finished_visits + late_cancellations + 4) * 100).
   - New patients start at 25 (Low). Medium: 30-49. High: >= 50.
   - Standard email reminder sent 24 hours before unconfirmed appointments; extra 48-hour reminder sent for High-Risk appointments.
   - Confirmed appointments are skipped to avoid duplicate reminders.
6. Account Deletion & RA 10173 (Data Privacy Act of 2012):
   - Patients may request deletion of "Profile Only" or "Profile + Clinical Records" from their profile.
   - Requires 6-digit email OTP (valid 10 minutes, max 5 attempts, 60-second resend cooldown) followed by a 24-hour hold period.
   - Deleting clinical records requires uploading a signed Affidavit of Deletion (PDF, JPG, or PNG, max 3 MB) stored in private Supabase Storage, and staff approval on the dashboard.
   - Without an attached affidavit and approval, clinical records are retained without patient identity as required by law.
7. Clinical Boundaries:
   - This AI assistant answers clinic procedures, scheduling, and policy questions only.
   - It NEVER gives medical/dental diagnoses, treatment plans, or medication prescriptions. Always consult the attending licensed dentist.
`.trim();

const MEDICAL_REFUSAL_RE =
  /\b(diagnos\w*|prescrib\w*|prescription|dosage|antibiotic\w*|amoxicillin|ibuprofen|mefenamic|paracetamol|painkiller|medicine|medication|drug|what disease|do i have|should i take|treat my|cure|swollen gum|toothache remedy|extract.*myself)\b/i;

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)?\d{3,4}[\s.-]?\d{4}/g;

/** Removes exact PII tokens (name, email, phone, address) and generic email/phone patterns from free text. */
export function stripPiiFromText(text: string | null | undefined, piiTokens: string[] = []): string {
  if (!text) return '';
  let out = String(text);
  const tokens = piiTokens
    .map((t) => String(t || '').trim())
    .filter((t) => t.length >= 2)
    .sort((a, b) => b.length - a.length);

  for (const tok of tokens) {
    const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(escaped, 'gi'), '[REDACTED]');
  }
  out = out.replace(EMAIL_RE, '[REDACTED_EMAIL]');
  out = out.replace(PHONE_RE, '[REDACTED_PHONE]');
  return out.trim();
}

function computeAge(birthday?: string | null): number | null {
  if (!birthday || !/^\d{4}-\d{2}-\d{2}$/.test(birthday)) return null;
  const b = new Date(`${birthday}T00:00:00Z`);
  if (isNaN(b.getTime())) return null;
  const now = new Date();
  let years = now.getUTCFullYear() - b.getUTCFullYear();
  const m = now.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < b.getUTCDate())) years--;
  return years >= 0 ? years : null;
}

export interface DeidentifiedSummaryPayload {
  demographics: {
    sex: string;
    age: number | null;
    bloodType: string | null;
  };
  medical: {
    allergies: string;
    medicalHistory: string;
    dentalHistory: string;
  };
  dentalChart: { toothNumber: number; condition: string }[];
  dentalExam: {
    examDate: string | null;
    xray: string[];
    perio: string[];
    occlusion: string[];
    appliances: string[];
    tmd: string[];
  } | null;
  visitHistory: {
    totalVisits: number;
    completed: number;
    noShows: number;
    cancelled: number;
    recentVisitDates: { date: string; status: string }[];
  };
  treatmentNotes: {
    date: string;
    diagnosis: string;
    procedure: string;
    materials: string;
    nextSteps: string;
  }[];
}

/**
 * Strictly strips all direct patient PII (name, email, phone, address, patientNo, guardian, emergency contact)
 * before any outbound Gemini API payload is constructed.
 */
export function buildDeidentifiedSummaryPayload(
  patient: Patient,
  notes: (TreatmentNote & { dentistName?: string })[],
  chartRows: DentalChart[],
  appointments: Appointment[],
): DeidentifiedSummaryPayload {
  const piiTokens = [
    patient.firstName,
    patient.middleName,
    patient.lastName,
    `${patient.firstName || ''} ${patient.lastName || ''}`.trim(),
    `${patient.lastName || ''}, ${patient.firstName || ''}`.trim(),
    patient.nickname,
    patient.email,
    patient.phone,
    patient.homePhone,
    patient.officePhone,
    patient.faxNo,
    patient.address,
    patient.guardianName,
    patient.emergencyContactName,
    patient.emergencyContactNumber,
    patient.referredBy,
    patient.patientNo,
  ].filter((x): x is string => Boolean(x && String(x).trim()));

  const chartMap = new Map<number, string>();
  for (const row of chartRows || []) {
    chartMap.set(row.toothNumber, row.condition);
  }
  if (chartMap.size === 0 && patient.dentalChart) {
    for (const [k, v] of Object.entries(patient.dentalChart)) {
      const n = Number(k);
      if (Number.isInteger(n) && v) chartMap.set(n, String(v));
    }
  }
  const dentalChart = [...chartMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([toothNumber, condition]) => ({ toothNumber, condition: stripPiiFromText(condition, piiTokens) }));

  const exam = patient.dentalExam
    ? {
        examDate: patient.dentalExam.examDate || null,
        xray: Array.isArray(patient.dentalExam.xray) ? patient.dentalExam.xray : [],
        perio: Array.isArray(patient.dentalExam.perio) ? patient.dentalExam.perio : [],
        occlusion: Array.isArray(patient.dentalExam.occlusion) ? patient.dentalExam.occlusion : [],
        appliances: Array.isArray(patient.dentalExam.appliances) ? patient.dentalExam.appliances : [],
        tmd: Array.isArray(patient.dentalExam.tmd) ? patient.dentalExam.tmd : [],
      }
    : null;

  const completed = appointments.filter((a) => a.status === 'completed').length;
  const noShows = appointments.filter((a) => a.status === 'no_show').length;
  const cancelled = appointments.filter((a) => a.status === 'cancelled').length;

  return {
    demographics: {
      sex: patient.sex || 'Unspecified',
      age: computeAge(patient.birthday),
      bloodType: patient.bloodType || null,
    },
    medical: {
      allergies: stripPiiFromText(patient.allergies, piiTokens) || 'None recorded',
      medicalHistory: stripPiiFromText(patient.medicalHistory, piiTokens) || 'None recorded',
      dentalHistory: stripPiiFromText(patient.dentalHistory, piiTokens) || 'None recorded',
    },
    dentalChart,
    dentalExam: exam,
    visitHistory: {
      totalVisits: appointments.length,
      completed,
      noShows,
      cancelled,
      recentVisitDates: [...appointments]
        .sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime))
        .slice(0, 8)
        .map((a) => ({ date: a.date, status: a.status })),
    },
    treatmentNotes: (notes || []).slice(0, 10).map((n) => ({
      date: n.createdAt ? new Date(n.createdAt).toISOString().slice(0, 10) : '',
      diagnosis: stripPiiFromText(n.diagnosis, piiTokens),
      procedure: stripPiiFromText(n.procedure, piiTokens),
      materials: stripPiiFromText(n.materials, piiTokens),
      nextSteps: stripPiiFromText(n.nextSteps, piiTokens),
    })),
  };
}

export function trimToWordLimit(text: string, maxWords = 200): string {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  return words.slice(0, maxWords).join(' ').replace(/[.,;:\-–]+$/, '') + '…';
}

function countWords(text: string): number {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}

@Injectable()
export class AiService {
  private logger = new Logger('AiService');

  constructor(
    private patients: PatientsService,
    private notes: NotesService,
    @InjectRepository(Appointment) private appts: Repository<Appointment>,
    private audit: AuditLogService,
  ) {}

  private async callGemini(systemInstruction: string, userPrompt: string, timeoutMs: number): Promise<string | null> {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) return null;

    const model = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 360 },
        }),
      });
      if (!res.ok) {
        this.logger.warn(`Gemini API returned HTTP ${res.status}`);
        return null;
      }
      const data: any = await res.json();
      const text = data?.candidates?.[0]?.content?.parts
        ?.map((p: any) => p?.text || '')
        .join('')
        .trim();
      return text || null;
    } catch (e: any) {
      this.logger.warn(`Gemini API request failed: ${e?.name === 'AbortError' ? 'timeout' : e?.message}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private localChatFallback(question: string): string {
    const q = question.toLowerCase();
    if (/hour|open|close|sunday|lunch|schedule|time/.test(q)) {
      return 'Clinic hours are Monday to Saturday, 9:00 AM to 5:00 PM (UTC+8), with a lunch break from 12:00 PM to 1:00 PM. Both branches are closed on Sundays. Appointments are booked in 1-hour slots.';
    }
    if (/branch|location|address|phone|contact/.test(q)) {
      return 'DentaFlow operates two branches in Dasmariñas, Cavite: Branch 1 - Main Clinic (Main St., 0917-000-0001) and Branch 2 - Satellite Clinic (Second Ave., 0917-000-0002).';
    }
    if (/cancel|reschedule|book|slot|double|secretary/.test(q)) {
      return 'Patients book, reschedule, and cancel their own 1-hour slots online. Secretaries manage schedules and process cancellations/status updates but do not book on behalf of patients. Cancelling or rescheduling releases the slot immediately; cancellations less than 24 hours before the visit count as late cancellations.';
    }
    if (/risk|no[- ]?show|remind|48|24/.test(q)) {
      return 'No-show risk is calculated by rule (new patients start at 25 Low; Medium is 30-49; High is 50+) and is visible only to staff without blocking bookings. Standard email reminders go out 24 hours before unconfirmed visits, with an extra 48-hour reminder for High-Risk visits. Confirmed visits are skipped.';
    }
    if (/delet|affidavit|otp|privacy|10173|hold/.test(q)) {
      return 'Under RA 10173, patients can request Profile Only or Profile + Clinical Records deletion. Every request requires a 6-digit email OTP (valid 10 min, max 5 tries, 60s resend cooldown) and a 24-hour hold. Deleting clinical records also requires a signed Affidavit of Deletion (PDF/JPG/PNG, max 3 MB) in private storage and staff approval.';
    }
    if (/service|clean|extract|fill|brace|consult/.test(q)) {
      return 'Available 1-hour clinic services include Dental Consultation, Oral Prophylaxis (Cleaning), Tooth Extraction, Dental Filling, and Braces Adjustment.';
    }
    return 'I can help with DentaFlow clinic hours (Mon-Sat 9:00 AM-5:00 PM UTC+8), branches, available services, online booking/cancellation rules, 24h/48h reminder policies, no-show risk scoring, and RA 10173 account deletion procedures.';
  }

  private localSummaryFallback(payload: DeidentifiedSummaryPayload): string {
    const parts: string[] = [];
    const demo = `${payload.demographics.sex}${payload.demographics.age != null ? `, age ${payload.demographics.age}` : ''}${payload.demographics.bloodType ? `, blood type ${payload.demographics.bloodType}` : ''}`;
    parts.push(`Patient profile (${demo}).`);
    parts.push(`Allergies: ${payload.medical.allergies}. Medical history: ${payload.medical.medicalHistory}.`);
    if (payload.dentalChart.length > 0) {
      const teeth = payload.dentalChart
        .slice(0, 8)
        .map((t) => `#${t.toothNumber} (${t.condition})`)
        .join(', ');
      parts.push(`Dental chart findings: ${teeth}${payload.dentalChart.length > 8 ? ` (+${payload.dentalChart.length - 8} more)` : ''}.`);
    } else {
      parts.push('No dental chart markings recorded.');
    }
    parts.push(
      `Visit history: ${payload.visitHistory.totalVisits} total (${payload.visitHistory.completed} completed, ${payload.visitHistory.noShows} no-show, ${payload.visitHistory.cancelled} cancelled).`,
    );
    if (payload.treatmentNotes.length > 0) {
      const recent = payload.treatmentNotes
        .slice(0, 3)
        .map((n) => `${n.date}: ${n.diagnosis} — ${n.procedure}${n.nextSteps ? ` (Next: ${n.nextSteps})` : ''}`)
        .join('; ');
      parts.push(`Recent notes: ${recent}.`);
    } else {
      parts.push('No treatment notes recorded yet.');
    }
    return trimToWordLimit(parts.join(' '), 200);
  }

  /** Staff-only Clinic Q&A Chatbot (REQ-22 to REQ-24, UC-06). Zero patient PII; never diagnoses/prescribes. */
  async chat(actor: AuthUser, rawMessage: string) {
    const cleanInput = String(rawMessage || '').trim();
    if (!cleanInput) {
      throw new BadRequestException('Please enter a question for the clinic assistant.');
    }
    if (cleanInput.length > 1000) {
      throw new BadRequestException('Question is too long. Please keep it under 1,000 characters.');
    }

    // Metadata-only RA 10173 audit log (never log prompt or response text)
    await this.audit.log({
      userId: actor.id,
      action: 'ai_chatbot_query',
      targetTable: 'ai_assistant',
      detail: 'feature=ai_chat',
    });

    if (MEDICAL_REFUSAL_RE.test(cleanInput)) {
      return {
        reply:
          'I cannot provide medical or dental diagnoses, clinical treatment recommendations, or prescriptions. Please consult the attending licensed dentist for clinical decisions. I can help with clinic hours, branches, booking/cancellation policies, reminders, or RA 10173 procedures.',
        label: 'AI-generated',
        refused: true,
        fallback: false,
      };
    }

    const sanitizedQuestion = stripPiiFromText(cleanInput);
    const systemInstruction = [
      'You are the DentaFlow Clinic Staff Assistant. Answer ONLY using the clinic reference text below.',
      'Rules:',
      '- Never issue medical/dental diagnoses, clinical opinions, or medication prescriptions.',
      '- Never ask for or repeat patient personal data (PII).',
      '- Keep answers concise, polite, and factual in plain language.',
      '',
      CLINIC_REFERENCE_TEXT,
    ].join('\n');

    const geminiReply = await this.callGemini(systemInstruction, sanitizedQuestion, 4500);
    if (geminiReply) {
      return {
        reply: geminiReply,
        label: 'AI-generated',
        refused: false,
        fallback: false,
      };
    }

    return {
      reply: this.localChatFallback(sanitizedQuestion),
      label: 'AI-generated',
      refused: false,
      fallback: true,
      notice: 'Gemini AI is currently unreachable or not configured; showing clinic reference guidance.',
    };
  }

  /** Dentist-only de-identified Patient Summary Draft (<=200 words, labeled AI-generated). */
  async summarizePatient(actor: AuthUser, patientId: number) {
    const [patient, notes, chartRows, appointments] = await Promise.all([
      this.patients.get(patientId),
      this.notes.listForPatient(patientId),
      this.patients.getChartRows(patientId),
      this.appts.find({ where: { patientId } }),
    ]);

    const deidentified = buildDeidentifiedSummaryPayload(patient, notes, chartRows, appointments);

    // Metadata-only RA 10173 audit log (never store AI prompt/output text)
    await this.audit.log({
      userId: actor.id,
      patientId,
      action: 'ai_patient_summary',
      targetTable: 'patients',
      targetId: patientId,
      detail: 'feature=ai_patient_summary',
    });

    const systemInstruction = [
      'You summarize de-identified dental patient histories for a licensed dentist.',
      'Strict rules:',
      '- Output a single concise clinical summary draft in 200 words or fewer.',
      '- Do NOT invent facts, do NOT issue new diagnoses, and do NOT prescribe medications.',
      '- Do NOT include personal identifiers.',
    ].join('\n');

    const userPrompt = `Summarize this de-identified patient clinical record in <=200 words:\n${JSON.stringify(deidentified)}`;
    const geminiSummary = await this.callGemini(systemInstruction, userPrompt, 9000);

    const fallback = !geminiSummary;
    const summary = trimToWordLimit(geminiSummary || this.localSummaryFallback(deidentified), 200);

    return {
      patientId,
      summary,
      wordCount: countWords(summary),
      label: 'AI-generated',
      requiresReview: true,
      fallback,
      ...(fallback
        ? { notice: 'Gemini AI is currently unreachable or not configured; displaying a structured de-identified draft.' }
        : {}),
      disclaimer:
        'AI-generated draft for dentist review only. Does not constitute a diagnosis or prescription and does not replace clinical judgment.',
    };
  }
}
