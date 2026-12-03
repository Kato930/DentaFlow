const BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ||
  (import.meta.env.VITE_API_URL as string | undefined) ||
  '/api';

export type Role = 'patient' | 'secretary' | 'dentist';
export interface User { id: number; email: string; role: Role; firstName: string; lastName: string; branchId?: number }

export function getToken() { try { return localStorage.getItem('df_token'); } catch { return null; } }
export function setToken(t: string | null) {
  try { t ? localStorage.setItem('df_token', t) : localStorage.removeItem('df_token'); } catch { /* ignore */ }
}

export class ApiError extends Error {
  constructor(message: string, public status: number, public data?: any) { super(message); }
}

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Cannot reach the server. Please check your connection and try again.', 0);
  }
  let data: any = null;
  try { data = await res.json(); } catch { /* no body */ }
  if (!res.ok) {
    const m = data?.message;
    throw new ApiError(Array.isArray(m) ? m.join(', ') : m || `Request failed (${res.status})`, res.status, data);
  }
  return data as T;
}

export const get = <T = any>(p: string) => api<T>('GET', p);
export const post = <T = any>(p: string, b?: unknown) => api<T>('POST', p, b ?? {});
export const patch = <T = any>(p: string, b?: unknown) => api<T>('PATCH', p, b ?? {});

// ---- shared types ----
export interface Appt {
  id: number; reference: string; patientId: number; dentistId: number; serviceId: number; branchId: number;
  date: string; startTime: string; endTime: string;
  status: 'scheduled' | 'booked' | 'confirmed' | 'cancelled' | 'completed' | 'no_show';
  patientName: string; patientNo?: string; patientPhone?: string; dentistName: string; serviceName: string;
  branchName?: string; reasonForVisit?: string | null; notes?: string | null;
  noContactInfo: boolean;
  // staff only (the API hides these from patients)
  riskScore?: number | null; riskLevel?: 'low' | 'medium' | 'high' | null; reminder24SentAt?: string | null; reminder48SentAt?: string | null;
}

const APPT_EVENT = 'dentalflow:appointments-changed';
export function broadcastApptChange() {
  try {
    window.dispatchEvent(new CustomEvent(APPT_EVENT));
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('dentalflow_appointments');
      ch.postMessage('changed');
      ch.close();
    }
  } catch { /* ignore */ }
}

export function subscribeApptChanges(cb: () => void): () => void {
  const onWin = () => cb();
  window.addEventListener(APPT_EVENT, onWin);
  let ch: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel('dentalflow_appointments');
      ch.onmessage = () => cb();
    }
  } catch { /* ignore */ }
  return () => {
    window.removeEventListener(APPT_EVENT, onWin);
    try { ch?.close(); } catch { /* ignore */ }
  };
}
export interface MailRow {
  id: number; kind: string; status: 'sent' | 'logged' | 'failed' | 'no_contact'; toEmail: string | null; subject: string;
  patientName: string; error: string | null; createdAt: string;
}
export interface Patient {
  id: number; patientNo: string; firstName: string; middleName?: string; lastName: string; sex?: string; birthday?: string;
  address?: string; email?: string; phone?: string; bloodType?: string; emergencyContactName?: string; emergencyContactNumber?: string;
  allergies?: string; medicalHistory?: string; dentalHistory?: string;
  dentalChart?: Record<string, string>; incomplete: boolean; branchId?: number; updatedAt?: string;
}
export interface Note { id: number; diagnosis: string; procedure: string; materials?: string; nextSteps?: string; createdAt: string; dentistId: number; dentistName?: string }

// ---- date helpers (clinic is in the Philippines, UTC+8) ----
export function today(): string { return new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10); }
export function addDays(d: string, n: number): string {
  const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10);
}
export function weekStart(d: string): string { const dow = new Date(d + 'T00:00:00Z').getUTCDay(); return addDays(d, -((dow + 6) % 7)); }
export function fmtDate(d: string) {
  return new Date(d + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
export function fmtTime(t: string) {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}
export function fmtStamp(iso: string) {
  return new Date(iso).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' });
}
export function age(birthday?: string) {
  if (!birthday) return '';
  const b = new Date(birthday), n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--;
  return String(a);
}

/** Opens a private file from the API (it needs the login token, so a plain link would not work). */
export async function openFile(path: string) {
  const res = await fetch(BASE + path, { headers: getToken() ? { Authorization: `Bearer ${getToken()}` } : {} });
  if (!res.ok) throw new ApiError('Could not open the file.', res.status);
  const url = URL.createObjectURL(await res.blob());
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Reads a chosen file as base64 for upload. */
export function readFileBase64(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
    fr.onerror = () => reject(new Error('Could not read the file.'));
    fr.readAsDataURL(f);
  });
}
