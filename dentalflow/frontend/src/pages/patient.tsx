import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Appt, broadcastApptChange, fmtDate, fmtStamp, fmtTime, get, Note, Patient, post, readFileBase64, subscribeApptChanges, today } from '../api';
import { BookingForm, errText, Msg, ReschedulePanel, StatusBadge } from '../components';

function useMine() {
  const [rows, setRows] = useState<Appt[] | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => { get<Appt[]>('/appointments/mine').then(setRows).catch((e) => setErr(errText(e))); }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 3000);
    const unsub = subscribeApptChanges(load);
    return () => { clearInterval(t); unsub(); };
  }, [load]);
  return { rows, err, load, setErr };
}

export function PatientHome() {
  const { rows, err } = useMine();
  const upcoming = (rows || []).filter((a) => ['scheduled', 'booked', 'confirmed'].includes(a.status) && a.date >= today()).reverse();
  return (
    <>
      <div className="row between"><h1>Welcome</h1><Link className="btn" to="book">Book an appointment</Link></div>
      <Msg kind="error">{err}</Msg>
      <div className="card">
        <h2>Upcoming appointments</h2>
        {rows === null ? <p className="muted">Loading…</p> : upcoming.length === 0 ? <div className="empty">You have no upcoming appointments.</div> : (
          <table><tbody>{upcoming.map((a) => (
            <tr key={a.id}><td>{fmtDate(a.date)}</td><td>{fmtTime(a.startTime)}</td><td>{a.serviceName}</td><td>{a.dentistName}{a.branchName ? ` · ${a.branchName}` : ''}</td><td><StatusBadge s={a.status} /></td></tr>
          ))}</tbody></table>
        )}
      </div>
    </>
  );
}

export function PatientBook() {
  return (<><h1>Book appointment</h1><BookingForm /></>);
}

export function PatientAppointments() {
  const { rows, err, load, setErr } = useMine();
  const [editing, setEditing] = useState<Appt | null>(null);
  const [info, setInfo] = useState('');

  const cancel = async (a: Appt) => {
    if (!confirm('Cancel this appointment?')) return;
    try { await post(`/appointments/${a.id}/cancel`); broadcastApptChange(); setInfo('Appointment cancelled.'); load(); } catch (e) { setErr(errText(e)); }
  };
  const confirmAttendance = async (a: Appt) => {
    try { await post(`/appointments/${a.id}/confirm`); broadcastApptChange(); setInfo('Thank you! Your attendance is confirmed.'); load(); } catch (e) { setErr(errText(e)); }
  };
  return (
    <>
      <h1>My appointments</h1>
      <Msg kind="error">{err}</Msg><Msg kind="ok">{info}</Msg>
      {editing && <ReschedulePanel appt={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setInfo('Appointment rescheduled. Your original slot was released.'); load(); }} />}
      <div className="card">
        {rows === null ? <p className="muted">Loading…</p> : rows.length === 0 ? <div className="empty">No appointments yet.</div> : (
          <table>
            <thead><tr><th>Date</th><th>Time</th><th>Service</th><th>Dentist / Branch</th><th>Status</th><th></th></tr></thead>
            <tbody>{rows.map((a) => {
              const active = ['scheduled', 'booked', 'confirmed'].includes(a.status) && a.date >= today();
              return (
                <tr key={a.id}>
                  <td>{fmtDate(a.date)}</td><td>{fmtTime(a.startTime)}</td><td>{a.serviceName}</td><td>{a.dentistName}{a.branchName ? ` · ${a.branchName}` : ''}</td>
                  <td><StatusBadge s={a.status} /></td>
                  <td>{active && <div className="row">
                    {['booked', 'scheduled'].includes(a.status) && <button className="small" onClick={() => confirmAttendance(a)}>Confirm attendance</button>}
                    <button className="small secondary" onClick={() => setEditing(a)}>Reschedule</button>
                    <button className="small danger" onClick={() => cancel(a)}>Cancel</button></div>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
      </div>
    </>
  );
}

export function PatientProfile() {
  const [p, setP] = useState<(Patient & { notes: Note[] }) | null>(null);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [showDel, setShowDel] = useState(false);
  const [clinical, setClinical] = useState(false);
  const [reason, setReason] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [otp, setOtp] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [del, setDel] = useState<{ status: string; executeAfter?: string; otpExpiresAt?: string; upcomingAppointmentsCount?: number } | null>(null);
  const loadDel = () => get('/patients/me/deletion-request').then(setDel).catch(() => undefined);
  useEffect(() => { get('/patients/me').then(setP).catch((e) => setErr(errText(e))); loadDel(); }, []);

  const run = async (fn: () => Promise<any>, ok?: string) => {
    setErr(''); setInfo('');
    try { const r = await fn(); if (ok) setInfo(ok); if (r?.sentTo) setSentTo(r.sentTo); await loadDel(); return r; }
    catch (e) { setErr(errText(e)); }
  };
  const startDelete = async () => {
    if (clinical && !file) { setErr('Please attach your signed affidavit of deletion.'); return; }
    if (file && file.size > 3 * 1024 * 1024) { setErr('The affidavit file is too large. The limit is 3 MB.'); return; }
    const affidavit = clinical && file ? { fileName: file.name, mime: file.type, data: await readFileBase64(file) } : undefined;
    await run(
      () => post('/patients/me/deletion-request', {
        scope: clinical ? 'profile_and_records' : 'profile_only',
        includeClinicalRecords: clinical,
        reason: reason.trim(),
        affidavit,
      }),
      'We emailed you a 6-digit code.',
    );
  };
  const verify = async () => { const r = await run(() => post('/patients/me/deletion-request/verify', { otp }), 'Verified. Please stop using this account while the request is held.'); if (r) { setOtp(''); setShowDel(false); } };
  const resend = () => run(() => post('/patients/me/deletion-request/resend'), 'A new code was sent.');
  const cancelDelete = () => { if (confirm('Cancel the deletion request and keep your account?')) run(() => post('/patients/me/deletion-request/cancel'), 'Deletion cancelled. Your account stays active.'); };

  return (
    <>
      <h1>My profile</h1>
      <Msg kind="error">{err}</Msg><Msg kind="ok">{info}</Msg>
      {!p ? <p className="muted">Loading…</p> : (
        <>
          <div className="card">
            <h2>{p.firstName} {p.middleName} {p.lastName} <span className="muted">{p.patientNo}</span></h2>
            <div className="grid cols-2">
              <div><div className="muted">Birthday</div>{p.birthday || '—'}<div className="muted">Sex</div>{p.sex || '—'}<div className="muted">Address</div>{p.address || '—'}</div>
              <div><div className="muted">Email</div>{p.email || '—'}<div className="muted">Mobile</div>{p.phone || '—'}<div className="muted">Allergies</div>{p.allergies || '—'}</div>
            </div>
          </div>
          <div className="card">
            <h2>Treatment history</h2>
            {p.notes.length === 0 ? <div className="empty">No treatment records yet.</div> : p.notes.map((n) => (
              <div className="note" key={n.id}><b>{fmtStamp(n.createdAt)}</b><br />Diagnosis: {n.diagnosis}<br />Procedure: {n.procedure}{n.nextSteps && <><br />Next steps: {n.nextSteps}</>}</div>
            ))}
          </div>
          <div className="card">
            <h2>Privacy</h2>
            <p className="muted">You may request deletion of your account and personal information. Deleting your dental records as well needs a signed affidavit of deletion. Records the clinic is legally required to keep will be retained without your name.</p>
            {del?.status === 'pending' ? (
              <>
                <Msg kind="ok">
                  Your deletion request is verified and on hold until {del.executeAfter ? fmtStamp(del.executeAfter) : 'the holding period ends'}.
                  {typeof del.upcomingAppointmentsCount === 'number' && del.upcomingAppointmentsCount > 0
                    ? ` ${del.upcomingAppointmentsCount} upcoming appointment(s) will be automatically cancelled and released when deletion completes.`
                    : ''}
                  {' '}Please stop using the account. You can still cancel before then.
                </Msg>
                <button className="secondary" onClick={cancelDelete}>Cancel deletion request</button>
              </>
            ) : del?.status === 'awaiting_otp' ? (
              <>
                <p>Enter the 6-digit code we emailed{sentTo ? ` to ${sentTo}` : ''}. It expires in 10 minutes.</p>
                <div className="row">
                  <input style={{ maxWidth: 160, letterSpacing: '.3em', fontSize: '1.2rem' }} inputMode="numeric" maxLength={6} placeholder="000000" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} autoFocus />
                  <button className="danger" onClick={verify} disabled={otp.length !== 6}>Verify and confirm deletion</button>
                  <button className="secondary" onClick={resend}>Resend code</button>
                  <button className="secondary" onClick={cancelDelete}>Cancel</button>
                </div>
              </>
            ) : !showDel ? <button className="danger" onClick={() => setShowDel(true)}>Delete patient account</button> : (
              <>
                <div className="field">
                  <label>Reason for account deletion</label>
                  <textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional: share why you are requesting deletion" />
                </div>
                <div className="field">
                  <label><input type="radio" name="scope" style={{ width: 'auto' }} checked={!clinical} onChange={() => setClinical(false)} /> <b>Delete my profile only.</b> Your treatment records stay with the clinic, without your name. We will email you a code to confirm.</label><br />
                  <label><input type="radio" name="scope" style={{ width: 'auto' }} checked={clinical} onChange={() => setClinical(true)} /> <b>Delete my profile and my dental records.</b> This cannot be undone and needs a signed affidavit of deletion.</label>
                </div>
                {clinical && (
                  <div className="field">
                    <label className="req">Signed affidavit of deletion</label>
                    <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] || null)} />
                    <p className="muted">Upload a scan or clear photo of your signed affidavit (PDF, JPG or PNG, up to 3 MB). The clinic checks it before any dental record is deleted, and keeps it on file as proof of your request.</p>
                  </div>
                )}
                <div className="row" style={{ marginTop: '.8rem' }}>
                  <button className="danger" onClick={startDelete} disabled={clinical && !file}>Send me a verification code</button>
                  <button className="secondary" onClick={() => setShowDel(false)}>Cancel</button>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}
