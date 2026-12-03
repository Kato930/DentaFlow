import { ReactNode, useEffect } from 'react';
import { Link } from 'react-router-dom';

/**
 * Terms and Conditions + Privacy Policy, shown as one document.
 * EDIT THE CLINIC DETAILS BELOW before going live, and have the text reviewed by the clinic's data protection officer.
 */
export const POLICY_VERSION = '2026-11-25';
const CLINIC = {
  name: 'DentaFlow Dental Clinic',
  address: '[clinic address]',
  dpoName: '[Data Protection Officer]',
  dpoEmail: '[dpo@clinic-email]',
  phone: '[clinic phone number]',
};

const H = ({ children }: { children: ReactNode }) => <h3 style={{ margin: '1.1rem 0 .3rem' }}>{children}</h3>;

export function PolicyContent() {
  return (
    <div className="policy">
      <p className="muted">Version {POLICY_VERSION}. Effective {POLICY_VERSION}.</p>

      <h2>Part 1: Terms and Conditions</h2>
      <p>These terms explain how you may use the {CLINIC.name} patient portal (“DentaFlow”). By creating an account you agree to them.</p>

      <H>1. Your account</H>
      <p>Give us true and complete details, and keep your email and password to yourself. You are responsible for what happens under your account. Tell us right away if you think someone else has used it.</p>

      <H>2. Booking and appointments</H>
      <p>You can book, change and cancel your own appointments in the portal. A booking is confirmed once you see the confirmation screen. Please cancel or reschedule at least 24 hours before your visit so we can offer the slot to another patient. We may record missed visits and late cancellations, and we may contact you, change your appointment, or ask you to confirm that you are coming. The clinic may also have to reschedule an appointment, for example when a dentist is unavailable.</p>

      <H>3. Emails and reminders</H>
      <p>We send confirmation and reminder emails about your appointments, and a verification code when you ask to delete your account. These are part of the service. Make sure the email on your account is one you read.</p>

      <H>4. Dental care</H>
      <p>The portal books visits and keeps your records. It does not give medical or dental advice. Your treatment is decided by your dentist, who will explain it to you, and you give your informed consent in the clinic on the clinic’s consent form.</p>

      <H>5. Using the portal properly</H>
      <p>Do not try to use another person’s account, interfere with the system, or enter false information. We may suspend an account that is misused.</p>

      <H>6. Deleting your account</H>
      <p>You can ask to delete your account from your profile. We email you a 6-digit code to confirm that it is you, and the deletion is carried out after a short waiting period during which you can cancel. Deleting your account removes your login and personal details. Dental records are different: the clinic has to keep clinical records under the law, so they stay, without your name, unless you also ask for them to be deleted with a signed affidavit of deletion and the clinic approves.</p>

      <H>7. Changes</H>
      <p>We may update these terms and the privacy policy below. If the changes are significant we will tell you, and where the law requires it we will ask for your consent again.</p>

      <h2 style={{ marginTop: '1.6rem' }}>Part 2: Privacy Policy</h2>

      <H>Our commitment</H>
      <p>{CLINIC.name} respects your right to privacy and protects your personal data in line with the Data Privacy Act of 2012 (Republic Act No. 10173) and its implementing rules. Your health information is sensitive personal information, and we handle it with extra care.</p>

      <H>Why we collect your personal data</H>
      <ul>
        <li><b>To give you dental care and manage your appointments:</b> booking, confirming, reminding, rescheduling and keeping your treatment history.</li>
        <li><b>To keep safe and complete patient records:</b> your medical and dental history help the dentist treat you safely.</li>
        <li><b>To contact you:</b> appointment confirmations, reminders and codes by email, and calls or messages when we cannot reach you.</li>
        <li><b>To run the clinic well:</b> schedules, attendance, and a no-show risk score that decides whether you get an earlier reminder. The score only affects reminders and is not shown to patients.</li>
        <li><b>To follow the law:</b> keeping clinical records and answering lawful requests from authorities.</li>
      </ul>

      <H>What we collect</H>
      <ul>
        <li><b>Account and identity:</b> name, birthdate, sex, email, mobile number, address, and your password (stored only in scrambled form, never as plain text).</li>
        <li><b>Patient information:</b> religion, nationality, occupation, other contact numbers, dental insurance, parent or guardian details for minors, who referred you, and your reason for consultation, when you give them to the clinic.</li>
        <li><b>Health information:</b> medical history answers, allergies, conditions, dental history, your dental chart and examination findings, X-ray notes, and treatment notes written by your dentist.</li>
        <li><b>Appointments and messages:</b> your bookings, cancellations, missed visits, and a log of the emails we sent you.</li>
        <li><b>Consent records:</b> that you initialed and signed the clinic’s informed consent form, and the date.</li>
        <li><b>For record deletion:</b> a signed affidavit of deletion, only if you ask to delete your dental records.</li>
      </ul>

      <H>How we collect it</H>
      <p>Most of it comes from you: when you register, book, fill in forms at the clinic, or talk to our staff. Your dentist and secretary add records as part of your care.</p>

      <H>How we store and protect it</H>
      <ul>
        <li>Records are kept in secure, access-controlled systems provided by our hosting and database providers.</li>
        <li>Access depends on role. Patients see only their own records. The secretary and dentists see patient records for their work.</li>
        <li>Passwords are stored in scrambled form. Account deletion needs an emailed verification code.</li>
        <li>Important actions, such as deletions, are written to an audit log.</li>
        <li>Documents you upload, such as an affidavit, are kept in private storage that is not open to the public.</li>
      </ul>

      <H>Who we share it with</H>
      <p>We do not sell or rent your personal data. We share it only with: our staff who need it for your care; service providers who host our systems or send our emails, under duties of confidentiality; and public authorities when the law requires it. We make sure providers handle your data only for the purposes above.</p>

      <H>How long we keep it</H>
      <p>We keep your account details while your account is active. Clinical records are kept for as long as the law and the clinic’s record-keeping rules require. After you delete your account, retained clinical records no longer carry your name. When data is no longer needed, we dispose of it securely.</p>

      <H>Your rights</H>
      <p>Under the Data Privacy Act you may ask to: see the personal data we hold about you; correct it if it is wrong or out of date; block or remove it, including by deleting your account; object to or restrict how it is used; receive a copy in a common format; and withdraw consent you have given, which does not affect what was done before you withdrew. To use these rights, contact our data protection officer below.</p>

      <H>Complaints</H>
      <p>Please contact us first and we will try to resolve your concern. You also have the right to complain to the National Privacy Commission.</p>

      <H>Contact us</H>
      <p>{CLINIC.dpoName}<br />{CLINIC.name}, {CLINIC.address}<br />Email: {CLINIC.dpoEmail} · Phone: {CLINIC.phone}</p>
    </div>
  );
}

/** The pop-up shown from the sign-up form. */
export function PolicyModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  return (
    <div className="modal-back" onClick={onClose} role="presentation">
      <div className="modal" role="dialog" aria-modal="true" aria-label="Terms and Conditions and Privacy Policy" onClick={(e) => e.stopPropagation()}>
        <div className="row between modal-head"><h2 style={{ margin: 0 }}>Terms and Conditions and Privacy Policy</h2><button type="button" className="secondary small" onClick={onClose}>Close</button></div>
        <div className="modal-body"><PolicyContent /></div>
        <div className="modal-foot"><button type="button" onClick={onClose}>I have read this</button></div>
      </div>
    </div>
  );
}

/** The full page, reached from the link on the login form. */
export function TermsPage() {
  return (
    <div className="auth-wrap" style={{ maxWidth: 760 }}>
      <div className="brand">
        <img src="/dentaflow-logo.jpg" alt="DentaFlow" />
        <span className="brand-sub">Clinic Management System</span>
      </div>
      <div className="card">
        <h1 style={{ marginTop: 0 }}>Terms and Conditions and Privacy Policy</h1>
        <PolicyContent />
        <p><Link to="/login">← Back to log in</Link></p>
      </div>
    </div>
  );
}
