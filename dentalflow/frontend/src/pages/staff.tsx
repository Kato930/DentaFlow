import { FormEvent, useEffect, useState } from 'react';
import { age, ApiError, Appt, fmtDate, fmtStamp, fmtTime, get, Note, openFile, Patient, patch, post, subscribeApptChanges } from '../api';
import { errText, Msg, PatientSearch, RiskBadge, ScheduleView } from '../components';
import { ChartForm, ConsentForm, InfoView, MedicalForm } from './record';

// ================= Secretary =================
export function SecretaryDashboard() {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [dels, setDels] = useState<any[]>([]);

  const decideClinical = async (id: number, approve: boolean) => {
    try {
      await post(`/deletion-requests/${id}/clinical`, { approve });
      setInfo(approve ? 'Clinical records marked for deletion with the account.' : 'Clinical records will be kept (legal retention).');
      load();
    } catch (e) { setErr(errText(e)); }
  };

  const approveDeletion = async (id: number) => {
    if (!confirm('Approve and execute this deletion request now? Personal details and login will be removed.')) return;
    try {
      await post(`/deletion-requests/${id}/approve`, {});
      setInfo('Deletion request approved and executed.');
      load();
    } catch (e) { setErr(errText(e)); }
  };

  const rejectDeletion = async (id: number) => {
    const reason = prompt('Optional reason for rejecting this deletion request:') ?? '';
    try {
      await post(`/deletion-requests/${id}/reject`, { reason });
      setInfo('Deletion request rejected. Patient account stays active.');
      load();
    } catch (e) { setErr(errText(e)); }
  };

  const load = () => {
    get('/dashboard').then(setD).catch((e) => setErr(errText(e)));
    get<any[]>('/deletion-requests').then(setDels).catch(() => undefined);
  };
  const sendReminders = async () => {
    setErr(''); setInfo('');
    try {
      const r = await post<{ sent: number; logged: number; failed: number; noContact: number }>('/reminders/run');
      const n = r.sent + r.logged;
      setInfo(`Reminders checked: ${n} sent${r.logged ? ' (printed to the API console: no SMTP server set)' : ''}, ${r.noContact} patient(s) without an email${r.failed ? `, ${r.failed} failed (will retry)` : ''}.`);
      load();
    } catch (e) { setErr(errText(e)); }
  };
  useEffect(() => {
    load();
    const t = setInterval(load, 3000);
    const unsub = subscribeApptChanges(load);
    return () => { clearInterval(t); unsub(); };
  }, []);

  return (
    <>
      <div className="row between"><h1>Dashboard</h1><button className="secondary small" onClick={sendReminders}>Send due reminders now</button></div>
      <Msg kind="error">{err}</Msg><Msg kind="ok">{info}</Msg>
      {d && d.mailFailedLast24h > 0 && (
        <Msg kind="warn">
          {d.mailFailedLast24h} email reminder(s) failed to send in the last 24 hours. Please follow up with upcoming patients manually.
        </Msg>
      )}
      {!d ? <p className="muted">Loading…</p> : (
        <>
          <div className="grid cols-3">
            <div className="card"><div className="stat">{d.todayTotal}</div><div className="muted">Appointments today</div></div>
            <div className="card"><div className="stat">{d.todayCancelled}</div><div className="muted">Cancelled today</div></div>
            <div className="card"><div className="stat">{d.pendingDeletionRequests}</div><div className="muted">Pending deletion requests</div></div>
            <div className="card"><div className="stat">{d.mailFailedLast24h}</div><div className="muted">Failed emails (24h)</div></div>
          </div>
          <div className="grid cols-2">
            <div className="card">
              <h2>Next appointments today</h2>
              {d.next.length === 0 ? <div className="empty">Nothing else scheduled today.</div> : (
                <table><tbody>{d.next.map((a: Appt) => <tr key={a.id}><td>{fmtTime(a.startTime)}</td><td>{a.patientName}</td><td>{a.serviceName}</td></tr>)}</tbody></table>
              )}
            </div>
            <div className="card">
              <h2>Reminded — Awaiting Confirmation</h2>
              {(d.awaitingResponse || []).length === 0 ? <div className="empty">No unconfirmed reminded appointments.</div> : (
                <table><tbody>{(d.awaitingResponse || []).map((a: Appt) => (
                  <tr key={a.id}>
                    <td>{a.patientName}</td>
                    <td>{fmtDate(a.date)} {fmtTime(a.startTime)}</td>
                    <td className="muted">{a.reminder24SentAt ? `Sent ${fmtStamp(a.reminder24SentAt)}` : 'Reminded'}</td>
                  </tr>
                ))}</tbody></table>
              )}
            </div>
          </div>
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
              <h2>No contact info — follow up manually</h2>
              {d.noContactInfo.length === 0 ? <div className="empty">All upcoming patients have contact details.</div> : (
                <table><tbody>{d.noContactInfo.map((a: Appt) => (
                  <tr key={a.id}><td>{a.patientName}</td><td>{fmtDate(a.date)} {fmtTime(a.startTime)}</td><td><span className="badge warn">No Contact Info</span></td></tr>
                ))}</tbody></table>
              )}
            </div>
          </div>
          {dels.length > 0 && (
            <div className="card">
              <h2>Account deletion requests (verified, on hold)</h2>
              <table>
                <thead><tr><th>Patient</th><th>Scope &amp; Reason</th><th>Hold ends</th><th>Affidavit</th><th>Actions</th></tr></thead>
                <tbody>{dels.map((r) => {
                  const needsAffidavitMissing = r.includeClinicalRecords && !r.hasAffidavit;
                  return (
                    <tr key={r.id}>
                      <td>
                        <b>{r.patientName}</b>
                        {typeof r.upcomingAppointmentsCount === 'number' && r.upcomingAppointmentsCount > 0 && (
                          <div className="muted">{r.upcomingAppointmentsCount} upcoming visit(s)</div>
                        )}
                      </td>
                      <td>
                        <span className={`badge ${r.includeClinicalRecords ? 'warn' : ''}`}>
                          {r.includeClinicalRecords ? 'Profile + Clinical' : 'Profile only'}
                        </span>
                        {r.reason && <div className="muted">{r.reason}</div>}
                        {r.clinicalDecision && (
                          <div className="muted">Clinical: {r.clinicalDecision}</div>
                        )}
                      </td>
                      <td>{r.executeAfter ? fmtStamp(r.executeAfter) : '—'}</td>
                      <td>
                        {r.hasAffidavit ? (
                          <button className="small secondary" onClick={() => openFile(`/deletion-requests/${r.id}/affidavit`).catch((e) => setErr(errText(e)))}>
                            View {r.affidavitName || 'affidavit'}
                          </button>
                        ) : (
                          <span className="muted">{r.includeClinicalRecords ? 'Missing' : 'Not needed'}</span>
                        )}
                      </td>
                      <td>
                        <div className="row">
                          <button
                            className="small danger"
                            disabled={needsAffidavitMissing}
                            title={needsAffidavitMissing ? 'An affidavit is required before approving clinical record deletion' : ''}
                            onClick={() => approveDeletion(r.id)}
                          >
                            Approve deletion
                          </button>
                          {r.includeClinicalRecords && !r.clinicalDecision && (
                            <button className="small secondary" onClick={() => decideClinical(r.id, false)}>
                              Keep clinical (legal)
                            </button>
                          )}
                          <button className="small secondary" onClick={() => rejectDeletion(r.id)}>
                            Reject
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}</tbody>
              </table>
              <p className="muted">Personal details are removed when approved or when the 24-hour hold ends. Dental records are only deleted if the patient attached a signed affidavit and staff approves.</p>
            </div>
          )}
        </>
      )}
    </>
  );
}

export const SecretarySchedule = () => <ScheduleView role="secretary" />;
export const DentistSchedule = () => <ScheduleView role="dentist" />;

// ================= Patient records =================
type Full = Patient & Record<string, any> & { notes: Note[] };

function PatientForm({
  initial,
  onSaved,
  onOpenExisting,
}: {
  initial?: Full;
  onSaved: (p: Patient) => void;
  onOpenExisting?: (id: number) => void;
}) {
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
      <Msg kind="warn">{dup ? <>
        {err} <b>{dup.patientNo}</b>{' '}
        {onOpenExisting && <button type="button" className="small" onClick={() => onOpenExisting(dup.id)}>Open existing profile</button>}{' '}
        <button type="button" className="small secondary" onClick={(e) => submit(e as any, true)}>Create anyway</button>
      </> : null}</Msg>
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
      <h3>Patient information record</h3>
      <div className="form-grid">
        <div className="field"><label>Nickname</label><input value={f.nickname || ''} onChange={set('nickname')} /></div>
        <div className="field"><label>Religion</label><input value={f.religion || ''} onChange={set('religion')} /></div>
        <div className="field"><label>Nationality</label><input value={f.nationality || ''} onChange={set('nationality')} /></div>
        <div className="field"><label>Occupation</label><input value={f.occupation || ''} onChange={set('occupation')} /></div>
        <div className="field"><label>Home no.</label><input value={f.homePhone || ''} onChange={set('homePhone')} /></div>
        <div className="field"><label>Office no.</label><input value={f.officePhone || ''} onChange={set('officePhone')} /></div>
        <div className="field"><label>Fax no.</label><input value={f.faxNo || ''} onChange={set('faxNo')} /></div>
        <div className="field"><label>Dental insurance</label><input value={f.dentalInsurance || ''} onChange={set('dentalInsurance')} /></div>
        <div className="field"><label>Effective date</label><input type="date" value={f.insuranceEffectiveDate || ''} onChange={set('insuranceEffectiveDate')} /></div>
      </div>
      <h3>For minors</h3>
      <div className="form-grid">
        <div className="field"><label>Parent / guardian’s name</label><input value={f.guardianName || ''} onChange={set('guardianName')} /></div>
        <div className="field"><label>Occupation</label><input value={f.guardianOccupation || ''} onChange={set('guardianOccupation')} /></div>
      </div>
      <div className="form-grid">
        <div className="field"><label>Whom may we thank for referring you?</label><input value={f.referredBy || ''} onChange={set('referredBy')} /></div>
        <div className="field"><label>Reason for dental consultation</label><input value={f.consultReason || ''} onChange={set('consultReason')} /></div>
      </div>
      <h3>Dental history</h3>
      <div className="form-grid">
        <div className="field"><label>Previous dentist: Dr.</label><input value={f.previousDentist || ''} onChange={set('previousDentist')} /></div>
        <div className="field"><label>Last dental visit</label><input value={f.lastDentalVisit || ''} onChange={set('lastDentalVisit')} placeholder="e.g. March 2026" /></div>
      </div>
      <div className="field"><label>Other dental history notes</label><textarea value={f.dentalHistory || ''} onChange={set('dentalHistory')} /></div>
      <p className="muted">Allergies and the medical history questionnaire are filled in on the Medical history tab of the patient’s record.</p>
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
  const [tab, setTab] = useState<'info' | 'medical' | 'consent' | 'chart' | 'notes' | 'visits'>('info');
  const [note, setNote] = useState({ diagnosis: '', procedure: '', materials: '', nextSteps: '' });
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null);
  const [showNote, setShowNote] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSummary, setAiSummary] = useState<{
    summary: string;
    wordCount: number;
    label: string;
    fallback?: boolean;
    notice?: string;
    disclaimer: string;
  } | null>(null);
  const [aiAccepted, setAiAccepted] = useState(false);

  const load = () => {
    get<Full>(`/patients/${id}`).then((r) => setP(r)).catch((e) => setErr(errText(e)));
    get<Appt[]>(`/appointments?patientId=${id}`).then(setAppts).catch(() => undefined);
  };
  useEffect(() => {
    setAiSummary(null);
    setAiAccepted(false);
    load();
  }, [id]); // eslint-disable-line

  const generateAiSummary = async () => {
    setAiBusy(true);
    setErr('');
    setAiAccepted(false);
    try {
      const res = await post<{
        summary: string;
        wordCount: number;
        label: string;
        fallback?: boolean;
        notice?: string;
        disclaimer: string;
      }>(`/ai/summarize/${id}`, {});
      setAiSummary(res);
    } catch (e2) {
      setErr(errText(e2));
    } finally {
      setAiBusy(false);
    }
  };

  const saveNote = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); setInfo('');
    if (!note.diagnosis.trim() || !note.procedure.trim()) { setErr('Please enter the diagnosis and procedure before saving.'); return; }
    try {
      if (editingNoteId) {
        await patch(`/patients/${id}/notes/${editingNoteId}`, note);
        setInfo('Treatment note updated.');
      } else {
        await post(`/patients/${id}/notes`, note);
        setInfo('Treatment notes saved.');
      }
      setNote({ diagnosis: '', procedure: '', materials: '', nextSteps: '' });
      setEditingNoteId(null);
      setShowNote(false);
      load();
    } catch (e2) { setErr(errText(e2)); }
  };

  if (!p) return <><button className="secondary" onClick={onBack}>← Back</button><Msg kind="error">{err}</Msg>{!err && <p className="muted">Loading…</p>}</>;
  if (editing && role === 'secretary') return <><button className="secondary" onClick={() => setEditing(false)}>← Cancel</button><PatientForm initial={p} onSaved={() => { setEditing(false); setInfo('Record Updated'); load(); }} /></>;

  return (
    <>
      <div className="row between" style={{ marginBottom: '.8rem' }}>
        <button className="secondary" onClick={onBack}>← Back to search</button>
        <div className="row">
          <button type="button" className="secondary" onClick={() => openFile(`/patients/${p.id}/pdf`).catch((e) => setErr(errText(e)))}>Download PDF</button>
          {role === 'secretary' && <button onClick={() => setEditing(true)}>Edit profile</button>}
        </div>
      </div>
      <Msg kind="error">{err}</Msg><Msg kind="ok">{info}</Msg>
      <div className="card">
        <div className="row between">
          <h2>{p.lastName}, {p.firstName} {p.middleName} <span className="muted">{p.patientNo}</span> {p.incomplete && <span className="badge warn">Incomplete profile</span>}</h2>
          {p.updatedAt && <span className="muted">Last saved: {fmtStamp(p.updatedAt)}</span>}
        </div>
        <div className="grid cols-3">
          <div><div className="muted">Sex / Age</div>{p.sex || '—'} / {age(p.birthday) || '—'}</div>
          <div><div className="muted">Birthday</div>{p.birthday || '—'}</div>
          <div><div className="muted">Mobile</div>{p.phone || '—'}</div>
          <div><div className="muted">Email</div>{p.email || '—'}</div>
          <div><div className="muted">Address</div>{p.address || '—'}</div>
          <div><div className="muted">Allergies</div>{p.allergies || '—'}</div>
        </div>
      </div>
      {role === 'dentist' && (
        <div className="card ai-card">
          <div className="row between">
            <div className="row">
              <h3 style={{ margin: 0 }}>AI Patient Summary Draft</h3>
              <span className="ai-badge">AI-generated · PII Stripped</span>
            </div>
            <button type="button" className="small" disabled={aiBusy} onClick={generateAiSummary}>
              {aiBusy ? 'Generating…' : aiSummary ? 'Regenerate Draft' : 'Generate AI Summary'}
            </button>
          </div>
          {!aiSummary ? (
            <p className="muted" style={{ margin: '.4rem 0 0' }}>
              Generates a &le;200-word de-identified draft from visit history, medical history, dental chart, and treatment notes (patient name, email, phone, and address are stripped before calling Gemini).
            </p>
          ) : (
            <div style={{ marginTop: '.6rem' }}>
              {aiSummary.fallback && aiSummary.notice && <Msg kind="warn">{aiSummary.notice}</Msg>}
              <p style={{ margin: '.4rem 0', lineHeight: 1.5 }}>{aiSummary.summary}</p>
              <div className="row between" style={{ marginTop: '.6rem' }}>
                <span className="muted">
                  <b>{aiSummary.label}</b> · {aiSummary.wordCount} words — {aiSummary.disclaimer}
                </span>
                <label className="row" style={{ margin: 0, fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    style={{ width: 'auto' }}
                    checked={aiAccepted}
                    onChange={(e) => setAiAccepted(e.target.checked)}
                  />
                  {aiAccepted ? 'Reviewed & accepted by dentist' : 'Mark reviewed & accepted'}
                </label>
              </div>
            </div>
          )}
        </div>
      )}
      <div className="toggle" style={{ margin: '.2rem 0 .8rem', flexWrap: 'wrap' }}>
        {([['info', 'Patient information'], ['medical', 'Medical history'], ['consent', 'Informed consent'], ['chart', 'Dental chart'], ['notes', 'Treatment notes'], ['visits', 'Appointments']] as const).map(([k, label]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {tab === 'info' && <InfoView p={p} />}
      {tab === 'medical' && <MedicalForm key={`m${p.id}`} p={p} onSaved={load} />}
      {tab === 'consent' && <ConsentForm key={`c${p.id}`} p={p} onSaved={load} />}
      {tab === 'chart' && <ChartForm key={`d${p.id}`} p={p} onSaved={load} />}
      {tab === 'notes' && <div className="card">
        <div className="row between">
          <h2>Treatment notes {role === 'secretary' && <span className="muted">(Read-only)</span>}</h2>
          {role === 'dentist' && !showNote && (
            <button onClick={() => { setEditingNoteId(null); setNote({ diagnosis: '', procedure: '', materials: '', nextSteps: '' }); setShowNote(true); }}>+ Add note</button>
          )}
        </div>
        {role === 'dentist' && showNote && (
          <form onSubmit={saveNote} className="card" style={{ background: '#fafcfc', marginTop: '.6rem' }}>
            <h3>{editingNoteId ? 'Edit treatment note' : 'New treatment note'}</h3>
            <div className="field"><label className="req">Diagnosis</label><textarea value={note.diagnosis} onChange={(e) => setNote({ ...note, diagnosis: e.target.value })} /></div>
            <div className="field"><label className="req">Procedure performed</label><textarea value={note.procedure} onChange={(e) => setNote({ ...note, procedure: e.target.value })} /></div>
            <div className="field"><label>Materials used</label><input value={note.materials} onChange={(e) => setNote({ ...note, materials: e.target.value })} /></div>
            <div className="field"><label>Recommended next steps</label><input value={note.nextSteps} onChange={(e) => setNote({ ...note, nextSteps: e.target.value })} /></div>
            <div className="row">
              <button>{editingNoteId ? 'Update note' : 'Save'}</button>
              <button type="button" className="secondary" onClick={() => { setShowNote(false); setEditingNoteId(null); }}>Discard</button>
            </div>
          </form>
        )}
        {p.notes.length === 0 ? <div className="empty">No treatment notes yet.</div> : p.notes.map((n) => (
          <div className="note" key={n.id}>
            <div className="row between">
              <span><b>{fmtStamp(n.createdAt)}</b>{n.dentistName ? ` · ${n.dentistName}` : ''}</span>
              {role === 'dentist' && (
                <button
                  type="button"
                  className="small secondary"
                  onClick={() => {
                    setEditingNoteId(n.id);
                    setNote({ diagnosis: n.diagnosis, procedure: n.procedure, materials: n.materials || '', nextSteps: n.nextSteps || '' });
                    setShowNote(true);
                  }}
                >
                  Edit
                </button>
              )}
            </div>
            <b>Diagnosis:</b> {n.diagnosis}<br /><b>Procedure:</b> {n.procedure}
            {n.materials && <><br /><b>Materials:</b> {n.materials}</>}{n.nextSteps && <><br /><b>Next steps:</b> {n.nextSteps}</>}
          </div>
        ))}
      </div>}
      {tab === 'visits' && <div className="card">
        <h2>Appointment history</h2>
        {appts.length === 0 ? <div className="empty">No appointments.</div> : (
          <table><tbody>{[...appts].reverse().map((a) => (
            <tr key={a.id}><td>{fmtDate(a.date)}</td><td>{fmtTime(a.startTime)}</td><td>{a.serviceName}</td><td>{a.dentistName}</td><td><span className={`badge ${a.status}`}>{a.status.replace('_', '-')}</span></td></tr>
          ))}</tbody></table>
        )}
      </div>}
    </>
  );
}

export function PatientsPage({ role }: { role: 'secretary' | 'dentist' }) {
  const [selected, setSelected] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  if (selected) return <PatientRecord id={selected} role={role} onBack={() => setSelected(null)} />;
  if (creating) return <><button className="secondary" onClick={() => setCreating(false)}>← Back</button><PatientForm onSaved={(p) => { setCreating(false); setSelected(p.id); }} onOpenExisting={(existingId) => { setCreating(false); setSelected(existingId); }} /></>;
  return (
    <>
      <div className="row between"><h1>Patient records</h1>{role === 'secretary' && <button onClick={() => setCreating(true)}>+ New patient</button>}</div>
      <div className="card"><PatientSearch onSelect={(p) => setSelected(p.id)} actionLabel="View" /></div>
    </>
  );
}
