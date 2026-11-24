import { FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { age, ApiError, Appt, fmtDate, fmtStamp, fmtTime, get, MailRow, Note, Patient, patch, post } from '../api';
import { BookingForm, errText, Msg, PatientSearch, RiskBadge, ScheduleView } from '../components';

// ================= Secretary =================
export function SecretaryDashboard() {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [assign, setAssign] = useState<Appt | null>(null);
  const [mail, setMail] = useState<MailRow[]>([]);
  const [dels, setDels] = useState<any[]>([]);
  const decide = async (id: number, approve: boolean) => {
    try { await post(`/deletion-requests/${id}/clinical`, { approve }); setInfo(approve ? 'Clinical records will be deleted with the account.' : 'Clinical records will be kept (legal retention).'); load(); }
    catch (e) { setErr(errText(e)); }
  };
  const [smtp, setSmtp] = useState<{ configured: boolean; ok: boolean; message: string } | null>(null);
  const [testTo, setTestTo] = useState('');
  const checkSmtp = () => get('/mail/status').then(setSmtp).catch(() => undefined);
  const sendTest = async () => {
    setErr(''); setInfo('');
    try { const r = await post<{ status: string }>('/mail/test', { to: testTo }); setInfo(r.status === 'sent' ? `Test email sent to ${testTo}.` : r.status === 'logged' ? 'No SMTP server set: the test email was printed in the API console.' : 'The test email failed. See the status above.'); load(); checkSmtp(); }
    catch (e) { setErr(errText(e)); }
  };
  const load = () => {
    get('/dashboard').then(setD).catch((e) => setErr(errText(e)));
    get<MailRow[]>('/reminders/log').then(setMail).catch(() => undefined);
    get<any[]>('/deletion-requests').then(setDels).catch(() => undefined);
  };
  useEffect(() => { checkSmtp(); }, []);
  const sendReminders = async () => {
    setErr(''); setInfo('');
    try {
      const r = await post<{ sent: number; logged: number; failed: number; noContact: number }>('/reminders/run');
      const n = r.sent + r.logged;
      setInfo(`Reminders checked: ${n} sent${r.logged ? ' (printed to the API console: no SMTP server set)' : ''}, ${r.noContact} patient(s) without an email${r.failed ? `, ${r.failed} failed (will retry)` : ''}.`);
      load();
    } catch (e) { setErr(errText(e)); }
  };
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, []);

  const doAssign = async (p: Patient) => {
    if (!assign) return;
    try {
      await post(`/appointments/${assign.id}/reassign`, { patientId: p.id });
      setInfo(`Slot reassigned to ${p.firstName} ${p.lastName}.`); setAssign(null); load();
    } catch (e) { setErr(errText(e)); }
  };

  return (
    <>
      <div className="row between"><h1>Dashboard</h1><button className="secondary small" onClick={sendReminders}>Send due reminders now</button></div>
      <Msg kind="error">{err}</Msg><Msg kind="ok">{info}</Msg>
      {!d ? <p className="muted">Loading…</p> : (
        <>
          <div className="grid cols-3">
            <div className="card"><div className="stat">{d.todayTotal}</div><div className="muted">Appointments today</div></div>
            <div className="card"><div className="stat">{d.todayCancelled}</div><div className="muted">Cancelled today</div></div>
            <div className="card"><div className="stat">{d.openSlots.length}</div><div className="muted">Open slots to reassign</div></div>
            <div className="card"><div className="stat">{d.pendingDeletionRequests}</div><div className="muted">Pending deletion requests</div></div>
          </div>
          <div className="grid cols-2">
            <div className="card">
              <h2>Next appointments today</h2>
              {d.next.length === 0 ? <div className="empty">Nothing else scheduled today.</div> : (
                <table><tbody>{d.next.map((a: Appt) => <tr key={a.id}><td>{fmtTime(a.startTime)}</td><td>{a.patientName}</td><td>{a.serviceName}</td></tr>)}</tbody></table>
              )}
            </div>
            <div className="card">
              <h2>Open slots (cancelled)</h2>
              {d.openSlots.length === 0 ? <div className="empty">No cancelled slots to reassign.</div> : (
                <table><tbody>{d.openSlots.map((a: Appt) => (
                  <tr key={a.id}><td>{fmtDate(a.date)} {fmtTime(a.startTime)}</td><td>{a.dentistName}</td>
                    <td><button className="small" onClick={() => setAssign(a)}>Assign patient</button></td></tr>
                ))}</tbody></table>
              )}
            </div>
          </div>
          {assign && (
            <div className="card">
              <div className="row between"><h2>Assign {fmtDate(assign.date)} {fmtTime(assign.startTime)} to…</h2><button className="secondary small" onClick={() => setAssign(null)}>Close</button></div>
              <PatientSearch onSelect={doAssign} actionLabel="Assign" />
            </div>
          )}
          <div className="grid cols-2">
            <div className="card">
              <h2>High no-show risk</h2>
              {d.highRisk.length === 0 ? <div className="empty">No high-risk appointments coming up.</div> : (
                <table><tbody>{d.highRisk.map((a: Appt) => (
                  <tr key={a.id}><td>{a.patientName}</td><td>{fmtDate(a.date)} {fmtTime(a.startTime)}</td><td><RiskBadge a={a} /> <span className="muted">{a.riskScore}</span></td></tr>
                ))}</tbody></table>
              )}
              <p className="muted">High-risk patients also get a reminder 48 hours before.</p>
            </div>
            <div className="card">
              <h2>Reminded, not confirmed yet</h2>
              {d.awaitingResponse.length === 0 ? <div className="empty">Everyone reminded has confirmed.</div> : (
                <table><tbody>{d.awaitingResponse.map((a: Appt) => (
                  <tr key={a.id}><td>{a.patientName}</td><td>{fmtDate(a.date)} {fmtTime(a.startTime)}</td><td>{a.patientPhone || <span className="badge warn">No phone</span>}</td></tr>
                ))}</tbody></table>
              )}
              <p className="muted">No reply to the reminder: call these patients.</p>
            </div>
          </div>
          <div className="card">
            <h2>No contact info — follow up manually</h2>
            {d.noContactInfo.length === 0 ? <div className="empty">All upcoming patients have contact details.</div> : (
              <table><tbody>{d.noContactInfo.map((a: Appt) => (
                <tr key={a.id}><td>{a.patientName}</td><td>{fmtDate(a.date)} {fmtTime(a.startTime)}</td><td><span className="badge warn">No Contact Info</span></td></tr>
              ))}</tbody></table>
            )}
          </div>
          {dels.length > 0 && (
            <div className="card">
              <h2>Account deletion requests (verified, on hold)</h2>
              <table>
                <thead><tr><th>Patient</th><th>Reason</th><th>Deletes on</th><th>Clinical records</th></tr></thead>
                <tbody>{dels.map((r) => (
                  <tr key={r.id}><td>{r.patientName}</td><td>{r.reason}</td><td>{r.executeAfter ? fmtStamp(r.executeAfter) : '—'}</td>
                    <td>{!r.includeClinicalRecords ? <span className="muted">Kept (not requested)</span> : r.clinicalDecision ? <span className={`badge ${r.clinicalDecision === 'approved' ? 'warn' : 'confirmed'}`}>{r.clinicalDecision === 'approved' ? 'Will be deleted' : 'Kept by law'}</span> : (
                      <div className="row"><button className="small danger" onClick={() => decide(r.id, true)}>Approve deletion</button><button className="small secondary" onClick={() => decide(r.id, false)}>Keep (legal)</button></div>)}</td></tr>
                ))}</tbody>
              </table>
              <p className="muted">Personal details are removed when the hold ends. Clinical records are only deleted if you approve here.</p>
            </div>
          )}
          <div className="card">
            <h2>Email log</h2>
            {smtp && <p className="row"><span className={`badge ${smtp.ok ? 'sent' : smtp.configured ? 'failed' : 'warn'}`}>{smtp.ok ? 'SMTP connected' : smtp.configured ? 'SMTP error' : 'SMTP not set'}</span> <span className="muted">{smtp.message}</span></p>}
            <div className="row" style={{ marginBottom: '.75rem' }}>
              <input style={{ maxWidth: 260 }} type="email" placeholder="your email, to send a test" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
              <button className="secondary small" onClick={sendTest} disabled={!testTo}>Send test email</button>
            </div>
            {d.mailFailedLast24h > 0 && <Msg kind="error">{d.mailFailedLast24h} email(s) failed in the last 24 hours. They are retried automatically.</Msg>}
            {mail.length === 0 ? <div className="empty">No emails sent yet.</div> : (
              <table>
                <thead><tr><th>When</th><th>Type</th><th>To</th><th>Patient</th><th>Status</th></tr></thead>
                <tbody>{mail.slice(0, 15).map((m) => (
                  <tr key={m.id}><td>{fmtStamp(m.createdAt)}</td><td>{m.kind.replace('_', ' ')}</td><td>{m.toEmail || '—'}</td><td>{m.patientName}</td>
                    <td><span className={`badge ${m.status}`} title={m.error || ''}>{m.status.replace('_', ' ')}</span></td></tr>
                ))}</tbody>
              </table>
            )}
          </div>
        </>
      )}
    </>
  );
}

export const SecretarySchedule = () => <ScheduleView role="secretary" />;
export const DentistSchedule = () => <ScheduleView role="dentist" />;

export function SecretaryBook() {
  const [p, setP] = useState<Patient | null>(null);
  return (
    <>
      <h1>Book for a patient</h1>
      {!p ? (
        <div className="card"><h2>1. Find the patient</h2>
          <PatientSearch onSelect={setP} actionLabel="Select" />
          <p className="muted">New patient? <Link to="../patients">Register them first</Link>.</p></div>
      ) : (
        <>
          <div className="card row between"><span>Booking for <b>{p.firstName} {p.lastName}</b> ({p.patientNo})</span>
            <button className="secondary small" onClick={() => setP(null)}>Change patient</button></div>
          <BookingForm patientId={p.id} />
        </>
      )}
    </>
  );
}

// ================= Patient records =================
const TEETH_TOP = ['18', '17', '16', '15', '14', '13', '12', '11', '21', '22', '23', '24', '25', '26', '27', '28'];
const TEETH_BOTTOM = ['48', '47', '46', '45', '44', '43', '42', '41', '31', '32', '33', '34', '35', '36', '37', '38'];
const CONDITIONS = ['', 'Cavity', 'Filled', 'Crown', 'Root canal', 'Missing', 'Needs extraction'];

function DentalChart({ chart, editable, onChange }: { chart: Record<string, string>; editable: boolean; onChange?: (c: Record<string, string>) => void }) {
  const row = (teeth: string[]) => (
    <div className="tooth-grid" style={{ gridTemplateColumns: 'repeat(16, 1fr)', marginBottom: '.5rem' }}>
      {teeth.map((t) => (
        <div key={t} className={`tooth ${chart[t] ? 'has' : ''}`}>
          <b>{t}</b>
          {editable ? (
            <select value={chart[t] || ''} onChange={(e) => { const c = { ...chart }; if (e.target.value) c[t] = e.target.value; else delete c[t]; onChange?.(c); }}>
              {CONDITIONS.map((c) => <option key={c} value={c}>{c || '—'}</option>)}
            </select>
          ) : (chart[t] || '—')}
        </div>
      ))}
    </div>
  );
  return <div style={{ overflowX: 'auto' }}><div style={{ minWidth: 900 }}>{row(TEETH_TOP)}{row(TEETH_BOTTOM)}</div></div>;
}

type Full = Patient & { notes: Note[] };

function PatientForm({ initial, onSaved }: { initial?: Full; onSaved: (p: Patient) => void }) {
  const [f, setF] = useState<any>(initial || { sex: '' });
  const [err, setErr] = useState('');
  const [dup, setDup] = useState<{ id: number; patientNo: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent, force = false) => {
    e.preventDefault();
    setBusy(true); setErr(''); setDup(null);
    try {
      const saved = initial
        ? await patch<Patient>(`/patients/${initial.id}`, f)
        : await post<Patient>(`/patients${force ? '?force=true' : ''}`, f);
      onSaved(saved);
    } catch (e2) {
      if (e2 instanceof ApiError && e2.status === 409) { setDup(e2.data?.existing); setErr(e2.message); } // TC-027
      else setErr(errText(e2));
    } finally { setBusy(false); }
  };

  return (
    <form className="card" onSubmit={(e) => submit(e)}>
      <h2>{initial ? 'Edit patient profile' : 'New patient'}</h2>
      <Msg kind="warn">{dup ? <>{err} <b>{dup.patientNo}</b> — <button type="button" className="small secondary" onClick={(e) => submit(e as any, true)}>Create anyway</button></> : null}</Msg>
      {!dup && <Msg kind="error">{err}</Msg>}
      <div className="form-grid">
        <div className="field"><label className="req">First name</label><input value={f.firstName || ''} onChange={set('firstName')} /></div>
        <div className="field"><label>Middle name</label><input value={f.middleName || ''} onChange={set('middleName')} /></div>
        <div className="field"><label className="req">Last name</label><input value={f.lastName || ''} onChange={set('lastName')} /></div>
        <div className="field"><label className="req">Birthday</label><input type="date" value={f.birthday || ''} onChange={set('birthday')} /></div>
        <div className="field"><label>Sex</label><select value={f.sex || ''} onChange={set('sex')}><option value="">—</option><option>Male</option><option>Female</option></select></div>
        <div className="field"><label>Mobile</label><input value={f.phone || ''} onChange={set('phone')} /></div>
        <div className="field"><label>Email</label><input type="email" value={f.email || ''} onChange={set('email')} /></div>
        <div className="field"><label>Address</label><input value={f.address || ''} onChange={set('address')} /></div>
      </div>
      <div className="field"><label>Allergies</label><input value={f.allergies || ''} onChange={set('allergies')} /></div>
      <div className="field"><label>Medical history</label><textarea value={f.medicalHistory || ''} onChange={set('medicalHistory')} /></div>
      <div className="field"><label>Dental history</label><textarea value={f.dentalHistory || ''} onChange={set('dentalHistory')} /></div>
      <button disabled={busy}>{busy ? 'Saving…' : initial ? 'Save changes' : 'Create patient'}</button>
    </form>
  );
}

function PatientRecord({ id, role, onBack }: { id: number; role: 'secretary' | 'dentist'; onBack: () => void }) {
  const [p, setP] = useState<Full | null>(null);
  const [appts, setAppts] = useState<Appt[]>([]);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [editing, setEditing] = useState(false);
  const [chart, setChart] = useState<Record<string, string> | null>(null);
  const [note, setNote] = useState({ diagnosis: '', procedure: '', materials: '', nextSteps: '' });
  const [showNote, setShowNote] = useState(false);

  const load = () => {
    get<Full>(`/patients/${id}`).then((r) => { setP(r); setChart(r.dentalChart || {}); }).catch((e) => setErr(errText(e)));
    get<Appt[]>(`/appointments?patientId=${id}`).then(setAppts).catch(() => undefined);
  };
  useEffect(load, [id]); // eslint-disable-line

  const saveChart = async () => {
    setErr(''); setInfo('');
    try { await patch(`/patients/${id}`, { dentalChart: chart }); setInfo('Record Updated'); load(); } catch (e) { setErr(errText(e)); }
  };
  const saveNote = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); setInfo('');
    if (!note.diagnosis.trim() || !note.procedure.trim()) { setErr('Please enter the diagnosis and procedure before saving.'); return; }
    try {
      await post(`/patients/${id}/notes`, note);
      setInfo('Treatment notes saved.'); setNote({ diagnosis: '', procedure: '', materials: '', nextSteps: '' }); setShowNote(false); load();
    } catch (e2) { setErr(errText(e2)); }
  };

  if (!p) return <><button className="secondary" onClick={onBack}>← Back</button><Msg kind="error">{err}</Msg>{!err && <p className="muted">Loading…</p>}</>;
  if (editing && role === 'secretary') return <><button className="secondary" onClick={() => setEditing(false)}>← Cancel</button><PatientForm initial={p} onSaved={() => { setEditing(false); setInfo('Record Updated'); load(); }} /></>;

  return (
    <>
      <div className="row between" style={{ marginBottom: '.8rem' }}>
        <button className="secondary" onClick={onBack}>← Back to search</button>
        {role === 'secretary' && <button onClick={() => setEditing(true)}>Edit profile</button>}
      </div>
      <Msg kind="error">{err}</Msg><Msg kind="ok">{info}</Msg>
      <div className="card">
        <h2>{p.lastName}, {p.firstName} {p.middleName} <span className="muted">{p.patientNo}</span> {p.incomplete && <span className="badge warn">Incomplete profile</span>}</h2>
        <div className="grid cols-3">
          <div><div className="muted">Sex / Age</div>{p.sex || '—'} / {age(p.birthday) || '—'}</div>
          <div><div className="muted">Birthday</div>{p.birthday || '—'}</div>
          <div><div className="muted">Mobile</div>{p.phone || '—'}</div>
          <div><div className="muted">Email</div>{p.email || '—'}</div>
          <div><div className="muted">Address</div>{p.address || '—'}</div>
          <div><div className="muted">Allergies</div>{p.allergies || '—'}</div>
        </div>
      </div>
      <div className="grid cols-2">
        <div className="card"><h3>Medical history</h3><p>{p.medicalHistory || '—'}</p></div>
        <div className="card"><h3>Dental history</h3><p>{p.dentalHistory || '—'}</p></div>
      </div>
      <div className="card">
        <div className="row between"><h2>Dental chart</h2>{role === 'secretary' && <button onClick={saveChart}>Update dental record</button>}</div>
        <DentalChart chart={chart || {}} editable={role === 'secretary'} onChange={setChart} />
      </div>
      <div className="card">
        <div className="row between"><h2>Treatment notes</h2>{role === 'dentist' && !showNote && <button onClick={() => setShowNote(true)}>+ Add note</button>}</div>
        {showNote && (
          <form onSubmit={saveNote} className="card" style={{ background: '#fafcfc' }}>
            <div className="field"><label className="req">Diagnosis</label><textarea value={note.diagnosis} onChange={(e) => setNote({ ...note, diagnosis: e.target.value })} /></div>
            <div className="field"><label className="req">Procedure performed</label><textarea value={note.procedure} onChange={(e) => setNote({ ...note, procedure: e.target.value })} /></div>
            <div className="field"><label>Materials used</label><input value={note.materials} onChange={(e) => setNote({ ...note, materials: e.target.value })} /></div>
            <div className="field"><label>Recommended next steps</label><input value={note.nextSteps} onChange={(e) => setNote({ ...note, nextSteps: e.target.value })} /></div>
            <div className="row"><button>Save</button><button type="button" className="secondary" onClick={() => setShowNote(false)}>Discard</button></div>
          </form>
        )}
        {p.notes.length === 0 ? <div className="empty">No treatment notes yet.</div> : p.notes.map((n) => (
          <div className="note" key={n.id}>
            <b>{fmtStamp(n.createdAt)}</b><br />
            <b>Diagnosis:</b> {n.diagnosis}<br /><b>Procedure:</b> {n.procedure}
            {n.materials && <><br /><b>Materials:</b> {n.materials}</>}{n.nextSteps && <><br /><b>Next steps:</b> {n.nextSteps}</>}
          </div>
        ))}
      </div>
      <div className="card">
        <h2>Appointment history</h2>
        {appts.length === 0 ? <div className="empty">No appointments.</div> : (
          <table><tbody>{[...appts].reverse().map((a) => (
            <tr key={a.id}><td>{fmtDate(a.date)}</td><td>{fmtTime(a.startTime)}</td><td>{a.serviceName}</td><td>{a.dentistName}</td><td><span className={`badge ${a.status}`}>{a.status.replace('_', '-')}</span></td></tr>
          ))}</tbody></table>
        )}
      </div>
    </>
  );
}

export function PatientsPage({ role }: { role: 'secretary' | 'dentist' }) {
  const [selected, setSelected] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  if (selected) return <PatientRecord id={selected} role={role} onBack={() => setSelected(null)} />;
  if (creating) return <><button className="secondary" onClick={() => setCreating(false)}>← Back</button><PatientForm onSaved={(p) => { setCreating(false); setSelected(p.id); }} /></>;
  return (
    <>
      <div className="row between"><h1>Patient records</h1>{role === 'secretary' && <button onClick={() => setCreating(true)}>+ New patient</button>}</div>
      <div className="card"><PatientSearch onSelect={(p) => setSelected(p.id)} actionLabel="View" /></div>
    </>
  );
}
