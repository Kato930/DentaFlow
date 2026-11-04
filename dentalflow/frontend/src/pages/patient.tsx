import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Appt, fmtDate, fmtStamp, fmtTime, get, Note, Patient, post, today } from '../api';
import { BookingForm, errText, Msg, ReschedulePanel, StatusBadge } from '../components';

function useMine() {
  const [rows, setRows] = useState<Appt[] | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => { get<Appt[]>('/appointments/mine').then(setRows).catch((e) => setErr(errText(e))); }, []);
  useEffect(load, [load]);
  return { rows, err, load, setErr };
}

export function PatientHome() {
  const { rows, err } = useMine();
  const upcoming = (rows || []).filter((a) => ['booked', 'confirmed'].includes(a.status) && a.date >= today()).reverse();
  return (
    <>
      <div className="row between"><h1>Welcome</h1><Link className="btn" to="book">Book an appointment</Link></div>
      <Msg kind="error">{err}</Msg>
      <div className="card">
        <h2>Upcoming appointments</h2>
        {rows === null ? <p className="muted">Loading…</p> : upcoming.length === 0 ? <div className="empty">You have no upcoming appointments.</div> : (
          <table><tbody>{upcoming.map((a) => (
            <tr key={a.id}><td>{fmtDate(a.date)}</td><td>{fmtTime(a.startTime)}</td><td>{a.serviceName}</td><td>{a.dentistName}</td><td><StatusBadge s={a.status} /></td></tr>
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
    try { await post(`/appointments/${a.id}/cancel`); setInfo('Appointment cancelled.'); load(); } catch (e) { setErr(errText(e)); }
  };
  return (
    <>
      <h1>My appointments</h1>
      <Msg kind="error">{err}</Msg><Msg kind="ok">{info}</Msg>
      {editing && <ReschedulePanel appt={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setInfo('Appointment rescheduled. Your original slot was released.'); load(); }} />}
      <div className="card">
        {rows === null ? <p className="muted">Loading…</p> : rows.length === 0 ? <div className="empty">No appointments yet.</div> : (
          <table>
            <thead><tr><th>Date</th><th>Time</th><th>Service</th><th>Dentist</th><th>Status</th><th></th></tr></thead>
            <tbody>{rows.map((a) => {
              const active = ['booked', 'confirmed'].includes(a.status) && a.date >= today();
              return (
                <tr key={a.id}>
                  <td>{fmtDate(a.date)}</td><td>{fmtTime(a.startTime)}</td><td>{a.serviceName}</td><td>{a.dentistName}</td>
                  <td><StatusBadge s={a.status} /></td>
                  <td>{active && <div className="row">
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
  const [reason, setReason] = useState('');
  const [extra, setExtra] = useState('');
  const [clinical, setClinical] = useState(false);
  useEffect(() => { get('/patients/me').then(setP).catch((e) => setErr(errText(e))); }, []);

  const requestDelete = async () => {
    setErr('');
    try {
      await post('/patients/me/deletion-request', { reason, additionalRequests: extra, includeClinicalRecords: clinical });
      setInfo('Your deletion request was submitted. The clinic will review it; some clinical records may be retained as required by law.');
      setShowDel(false);
    } catch (e) { setErr(errText(e)); }
  };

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
            <p className="muted">You may request deletion of your account and personal information. Records the clinic is legally required to keep will be retained.</p>
            {!showDel ? <button className="danger" onClick={() => setShowDel(true)}>Delete patient account</button> : (
              <>
                <div className="field"><label className="req">Reason for deletion</label><textarea value={reason} onChange={(e) => setReason(e.target.value)} /></div>
                <div className="field"><label>Additional requests</label><textarea value={extra} onChange={(e) => setExtra(e.target.value)} /></div>
                <label><input type="checkbox" style={{ width: 'auto' }} checked={clinical} onChange={(e) => setClinical(e.target.checked)} /> Also request deletion of clinical records (may be partially denied; cannot be recovered)</label>
                <div className="row" style={{ marginTop: '.8rem' }}>
                  <button className="danger" onClick={requestDelete}>Confirm deletion request</button>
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
