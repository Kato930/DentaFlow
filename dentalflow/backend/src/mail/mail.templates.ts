export const CLINIC_NAME = process.env.CLINIC_NAME || 'DentaFlow Dental Clinic';

// ---------------- message templates ----------------
export interface ApptMail {
  patientName: string; date: string; time: string; serviceName: string; dentistName: string;
  branchName: string; branchPhone: string; reference: string;
}

function when(a: ApptMail) {
  const d = new Date(a.date + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const [h, m] = a.time.split(':').map(Number);
  return `${d} at ${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}
const details = (a: ApptMail) =>
  `Date and time: ${when(a)}\nService: ${a.serviceName}\nDentist: ${a.dentistName}\nBranch: ${a.branchName}\nReference: ${a.reference}`;
const footer = (a: ApptMail) =>
  `\nTo cancel or reschedule, log in to your account or call the clinic at ${a.branchPhone}.\n\n${CLINIC_NAME}`;

export function confirmationMail(a: ApptMail, highRisk: boolean, updated = false) {
  const reminders = highRisk
    ? 'You will get a reminder 48 hours and again 24 hours before your appointment.'
    : 'You will get a reminder 24 hours before your appointment.';
  return {
    subject: updated ? `Your appointment was updated (${a.reference})` : `Appointment confirmed (${a.reference})`,
    text: `Hello ${a.patientName},\n\n${updated ? 'Your appointment has been updated.' : 'Your appointment is booked.'}\n\n${details(a)}\n\n${reminders}\n${footer(a)}`,
  };
}

export function cancellationMail(a: ApptMail) {
  return {
    subject: `Appointment cancelled (${a.reference})`,
    text: `Hello ${a.patientName},\n\nYour dental appointment has been cancelled and the time slot has been released.\n\n${details(a)}\n\nIf you would like to book another visit, please log in to your DentaFlow account or call the clinic at ${a.branchPhone}.\n\n${CLINIC_NAME}`,
  };
}

export function reminderMail(a: ApptMail, hours: 24 | 48) {
  return {
    subject: `Reminder: your dental appointment on ${a.date} (${a.reference})`,
    text: `Hello ${a.patientName},\n\nThis is a reminder that you have a dental appointment in about ${hours} hours.\n\n${details(a)}\n\nPlease log in and press "Confirm attendance", or call ${a.branchPhone} if you can no longer come so we can offer your slot to another patient.\n\n${CLINIC_NAME}`,
  };
}

export function slotOpenMail(a: ApptMail) {
  return {
    subject: `Slot open: ${a.date} ${a.time}`,
    text: `A slot is now open.\n\n${details(a)}\nCancelled patient: ${a.patientName}\n\nIt now shows under Open slots, and patients can book it themselves.\n\n${CLINIC_NAME}`,
  };
}

export function otpMail(name: string, code: string, minutes: number) {
  return {
    subject: `Your DentaFlow verification code: ${code}`,
    text: `Hello ${name},\n\nYour one-time code to confirm the deletion of your DentaFlow account is:\n\n    ${code}\n\nIt expires in ${minutes} minutes. If you did not ask to delete your account, ignore this email and do not share the code with anyone.\n\n${CLINIC_NAME}`,
  };
}

export function deletionScheduledMail(name: string, hours: number, when: string) {
  return {
    subject: 'Account deletion request received',
    text: `Hello ${name},\n\nWe received and verified your request to delete your account. Please stop using the account. It will be held for ${hours} hours (until about ${when}) and you can cancel it from your profile before then.\n\nRecords the clinic is legally required to keep will be retained.\n\n${CLINIC_NAME}`,
  };
}

export function deletionProceedMail(name: string, clinicalNote: string) {
  return {
    subject: 'Your account deletion is going ahead',
    text: `Hello ${name},\n\nThe holding period has ended and your account deletion is now being carried out: your account login and personal details are being removed.\n\n${clinicalNote}\n\n${CLINIC_NAME}`,
  };
}

export function deletionRejectedMail(name: string, reason?: string) {
  const detail = reason?.trim() ? `\n\nReason provided by the clinic: ${reason.trim()}` : '';
  return {
    subject: 'Update on your account deletion request',
    text: `Hello ${name},\n\nYour account deletion request has been reviewed and rejected by the clinic. Your account and records remain active.${detail}\n\nIf you have questions, please contact the clinic directly.\n\n${CLINIC_NAME}`,
  };
}
