import { Fragment, ReactNode, useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { age, Appt, addDays, ApiError, broadcastApptChange, fmtDate, fmtTime, get, patch, Patient, post, subscribeApptChanges, today, weekStart } from './api';
import { useAuth } from './auth';

// ---------- layout ----------
export function Layout({ links }: { links: [string, string][] }) {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  return (
    <>
      <div className="topbar">
        <span className="brand-wrap">
          <img src="/dentaflow-logo.jpg" alt="DentaFlow" className="brand-logo" />
          <span className="logo">DentaFlow</span>
        </span>
        <nav>
          {links.map(([to, label]) => (
            <NavLink key={to} to={to} end={links[0][0] === to} className={({ isActive }) => (isActive ? 'active' : '')}>{label}</NavLink>
          ))}
        </nav>
        <span className="who">{user?.firstName} {user?.lastName} · {user?.role}</span>
        <button className="secondary small" onClick={() => { logout(); nav('/login'); }}>Log out</button>
      </div>
      <div className="container"><Outlet /></div>
    </>
  );
}

export function Msg({ kind, children }: { kind: 'error' | 'ok' | 'warn'; children?: ReactNode }) {
  return children ? <div className={`alert ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div> : null;
}

export const errText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : 'Something went wrong');

export function StatusBadge({ s }: { s: string }) {
  return <span className={`badge ${s}`}>{s.replace('_', '-')}</span>;
}

/** No-show risk flag for the secretary and dentist (REQ-09, REQ-31). Low risk shows nothing. */
export function RiskBadge({ a }: { a: Appt }) {
  if (!a.riskLevel || a.riskLevel === 'low' || !['scheduled', 'booked', 'confirmed'].includes(a.status)) return null;
  return <span className={`badge ${a.riskLevel === 'high' ? 'bad' : 'warn'}`} title={`No-show risk score ${a.riskScore}`}>{a.riskLevel === 'high' ? 'High no-show risk' : 'Medium risk'}</span>;
}

// ---------- slot picker ----------
interface Slot { time: string; available: boolean }
export function SlotPicker({ dentistId, date, value, onChange, refreshKey }: {
  dentistId?: number; date: string; value: string; onChange: (t: string) => void; refreshKey?: number;
}) {
  const [data, setData] = useState<{ closed: boolean; slots: Slot[] } | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    setData(null); setErr('');
    if (!dentistId || !date) return;
    get(`/slots?dentistId=${dentistId}&date=${date}`).then(setData).catch((e) => setErr(errText(e)));
  }, [dentistId, date, refreshKey]);
  if (!dentistId || !date) return <p className="muted">Select a dentist and date to see available times.</p>;
  if (err) return <Msg kind="error">{err}</Msg>;
  if (!data) return <p className="muted">Loading slots…</p>;
  if (data.closed) return <Msg kind="warn">The clinic is closed on this day. Please pick another date.</Msg>;
  if (!data.slots.some((s) => s.available)) return <Msg kind="warn">No appointment slots are available for this date. Please select another date or dentist.</Msg>; // TC-003
  return (
    <div className="slots">
      {data.slots.map((s) => (
        <button type="button" key={s.time} disabled={!s.available} className={`slot ${value === s.time ? 'sel' : ''}`} onClick={() => onChange(s.time)}>
          {fmtTime(s.time)}
        </button>
      ))}
    </div>
  );
}

// ---------- booking form (UC-03, patient self-service only per SRS v1.1) ----------
export function BookingForm({ onDone }: { onDone?: (a: Appt) => void }) {
  const [branches, setBranches] = useState<{ id: number; name: string }[]>([]);
  const [dentists, setDentists] = useState<{ id: number; name: string; branchId: number }[]>([]);
  const [services, setServices] = useState<{ id: number; name: string }[]>([]);
  const [branchId, setBranchId] = useState<number>(0);
  const [dentistId, setDentistId] = useState<number>(0);
  const [serviceId, setServiceId] = useState<number>(0);
  const [date, setDate] = useState(addDays(today(), 1));
  const [time, setTime] = useState('');
  const [notes, setNotes] = useState('');
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<Appt | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    Promise.all([get('/branches'), get('/dentists'), get('/services')]).then(([b, d, s]) => {
      setBranches(b); setDentists(d); setServices(s);
      setBranchId(b[0]?.id || 0);
    }).catch((e) => setErr(errText(e)));
  }, []);
  const branchDentists = dentists.filter((d) => d.branchId === branchId);
  useEffect(() => { setDentistId(branchDentists[0]?.id || 0); setTime(''); }, [branchId, dentists]); // eslint-disable-line

  const serviceName = services.find((s) => s.id === serviceId)?.name;
  const dentistName = dentists.find((d) => d.id === dentistId)?.name;
  const branchName = branches.find((b) => b.id === branchId)?.name;

  const goReview = () => {
    if (!serviceId) { setErr('Please select a dental service'); return; }
    if (!dentistId) { setErr('Please select a dentist'); return; }
    if (!date) { setErr('Please select a preferred date'); return; }
    if (!time) { setErr('Please select a preferred date and time'); return; }
    setErr(''); setReview(true);
  };

  const confirm = async () => {
    setBusy(true); setErr('');
    try {
      const a = await post<Appt>('/appointments', {
        dentistId, serviceId, date, startTime: time,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      broadcastApptChange();
      setDone(a); onDone?.(a);
    } catch (e) {
      setErr(errText(e));
      if (e instanceof ApiError && e.status === 409) { setReview(false); setTime(''); setRefresh((n) => n + 1); } // TC-004
    } finally { setBusy(false); }
  };

  if (done) {
    return (
      <div className="card">
        <Msg kind="ok">Appointment booked! Reference <b>{done.reference}</b></Msg>
        <p>
          <b>{done.serviceName}</b> with {done.dentistName}
          {done.branchName ? ` · ${done.branchName}` : ''}<br />
          {fmtDate(done.date)} at {fmtTime(done.startTime)}
        </p>
        <button onClick={() => { setDone(null); setReview(false); setTime(''); setNotes(''); setServiceId(0); setRefresh((n) => n + 1); }}>Book another</button>
      </div>
    );
  }

  if (review) {
    return (
      <div className="card">
        <h2>Review appointment</h2>
        <Msg kind="error">{err}</Msg>
        <table><tbody>
          <tr><th>Service</th><td>{serviceName}</td></tr>
          <tr><th>Dentist</th><td>{dentistName}</td></tr>
          <tr><th>Branch</th><td>{branchName}</td></tr>
          <tr><th>Date</th><td>{fmtDate(date)}</td></tr>
          <tr><th>Time</th><td>{fmtTime(time)}</td></tr>
          {notes.trim() && <tr><th>Reason / Notes</th><td>{notes.trim()}</td></tr>}
        </tbody></table>
        <div className="row" style={{ marginTop: '1rem' }}>
          <button onClick={confirm} disabled={busy}>{busy ? 'Booking…' : 'Confirm appointment'}</button>
          <button className="secondary" onClick={() => setReview(false)}>Change appointment details</button>
          <button className="danger" onClick={() => { setReview(false); setTime(''); }}>Cancel</button>
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <h2>Book an appointment</h2>
      <Msg kind="error">{err}</Msg>
      <div className="form-grid">
        <div className="field"><label className="req">Dental service</label>
          <select value={serviceId} onChange={(e) => setServiceId(Number(e.target.value))}>
            <option value={0}>Select a service…</option>
            {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select></div>
        <div className="field"><label className="req">Branch</label>
          <select value={branchId} onChange={(e) => setBranchId(Number(e.target.value))}>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select></div>
        <div className="field"><label className="req">Dentist</label>
          <select value={dentistId} onChange={(e) => { setDentistId(Number(e.target.value)); setTime(''); }}>
            {branchDentists.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select></div>
        <div className="field"><label className="req">Date</label>
          <input type="date" min={today()} value={date} onChange={(e) => { setDate(e.target.value); setTime(''); }} /></div>
      </div>
      <label className="req">Available 1-hour slots (UTC+8)</label>
      <SlotPicker dentistId={dentistId} date={date} value={time} onChange={setTime} refreshKey={refresh} />
      <div className="field" style={{ marginTop: '.9rem' }}>
        <label>Reason for visit / notes (optional)</label>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Describe symptoms or visit notes…" />
      </div>
      <div style={{ marginTop: '1rem' }}><button onClick={goReview}>Continue</button></div>
    </div>
  );
}

// ---------- appointment reschedule inline ----------
export function ReschedulePanel({ appt, onSaved, onClose }: { appt: Appt; onSaved: () => void; onClose: () => void }) {
  const [date, setDate] = useState(appt.date < today() ? today() : appt.date);
  const [time, setTime] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!time) { setErr('Please pick a new time slot'); return; }
    setBusy(true); setErr('');
    try {
      await patch(`/appointments/${appt.id}/reschedule`, { date, startTime: time });
      broadcastApptChange();
      onSaved();
    }
    catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  return (
    <div className="card" style={{ background: '#fafcfc' }}>
      <h3>Reschedule — {appt.serviceName}</h3>
      <Msg kind="error">{err}</Msg>
      <div className="field" style={{ maxWidth: 220 }}><label className="req">New date</label>
        <input type="date" min={today()} value={date} onChange={(e) => { setDate(e.target.value); setTime(''); }} /></div>
      <SlotPicker dentistId={appt.dentistId} date={date} value={time} onChange={setTime} />
      <div className="row" style={{ marginTop: '.8rem' }}>
        <button onClick={save} disabled={busy}>Save new time</button>
        <button className="secondary" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

// ---------- schedule (UC-09): daily/weekly toggle + branch filter + <=3s live refresh ----------
export function ScheduleView({ role }: { role: 'secretary' | 'dentist' }) {
  const [mode, setMode] = useState<'day' | 'week'>('day');
  const [date, setDate] = useState(today());
  const [branches, setBranches] = useState<{ id: number; name: string }[]>([]);
  const [branchId, setBranchId] = useState<string>('');
  const [rows, setRows] = useState<Appt[] | null>(null);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState<Appt | null>(null);
  const [info, setInfo] = useState('');

  useEffect(() => {
    if (role === 'dentist') {
      get<{ id: number; name: string }[]>('/branches').then(setBranches).catch(() => undefined);
    }
  }, [role]);

  const load = useCallback(() => {
    setErr('');
    const from = mode === 'week' ? weekStart(date) : date;
    const to = mode === 'week' ? addDays(from, 6) : date;
    const branchParam = role === 'dentist' && branchId ? `&branchId=${branchId}` : '';
    get<Appt[]>(`/appointments?from=${from}&to=${to}${branchParam}`)
      .then(setRows)
      .catch((e) => { setRows(null); setErr(errText(e)); }); // TC-031
  }, [mode, date, role, branchId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 3000); // reflects changes within <=3s without reload
    const unsub = subscribeApptChanges(load);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(t);
      unsub();
      window.removeEventListener('focus', onFocus);
    };
  }, [load]);

  const act = async (fn: () => Promise<unknown>, msg: string) => {
    setErr(''); setInfo('');
    try { await fn(); broadcastApptChange(); setInfo(msg); load(); } catch (e) { setErr(errText(e)); }
  };

  const days = mode === 'week' ? Array.from({ length: 7 }, (_, i) => addDays(weekStart(date), i)) : [date];

  const actions = (a: Appt) => (
    <div className="row">
      {['scheduled', 'booked'].includes(a.status) && (
        <button className="small" onClick={() => act(() => patch(`/appointments/${a.id}/status`, { status: 'confirmed' }), 'Appointment confirmed.')}>Confirm</button>
      )}
      {['scheduled', 'booked', 'confirmed'].includes(a.status) && <>
        {role === 'secretary' && <button className="small secondary" onClick={() => setEditing(a)}>Reschedule</button>}
        <button className="small secondary" onClick={() => act(() => patch(`/appointments/${a.id}/status`, { status: 'completed' }), 'Marked completed.')}>Done</button>
        <button className="small secondary" onClick={() => act(() => patch(`/appointments/${a.id}/status`, { status: 'no_show' }), 'Marked as no-show.')}>No-show</button>
        <button className="small danger" onClick={() => { if (confirm('Cancel this appointment? The slot will be released.')) act(() => post(`/appointments/${a.id}/cancel`), 'Cancelled — the slot is open again.'); }}>Cancel</button>
      </>}
      {role === 'secretary' && a.status === 'cancelled' && (
        <button className="small secondary" onClick={() => setEditing(a)}>Restore / reschedule</button>
      )}
    </div>
  );

  return (
    <>
      <div className="row between" style={{ marginBottom: '1rem' }}>
        <h1>{role === 'dentist' ? 'My Schedule' : 'Appointment Schedule'}</h1>
        <div className="row">
          {role === 'dentist' && branches.length > 0 && (
            <select style={{ width: 'auto' }} aria-label="Filter by branch" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              <option value="">All branches</option>
              {branches.map((b) => <option key={b.id} value={String(b.id)}>{b.name}</option>)}
            </select>
          )}
          <div className="toggle">
            <button className={mode === 'day' ? 'on' : ''} onClick={() => setMode('day')}>Daily</button>
            <button className={mode === 'week' ? 'on' : ''} onClick={() => setMode('week')}>Weekly</button>
          </div>
          <button className="secondary small" onClick={() => setDate(addDays(date, mode === 'week' ? -7 : -1))}>‹</button>
          <input type="date" style={{ width: 'auto' }} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          <button className="secondary small" onClick={() => setDate(addDays(date, mode === 'week' ? 7 : 1))}>›</button>
          <button className="secondary small" onClick={() => setDate(today())}>Today</button>
        </div>
      </div>
      <Msg kind="error">{err && <>{err} <button className="small secondary" onClick={load}>Retry</button></>}</Msg>
      <Msg kind="ok">{info}</Msg>
      {editing && <ReschedulePanel appt={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setInfo('Appointment rescheduled.'); load(); }} />}
      {rows === null && !err ? <p className="muted">Loading…</p> : null}
      {rows && mode === 'day' && (
        <div className="card">
          <h2>{fmtDate(date)}</h2>
          {rows.length === 0 ? <div className="empty">No appointments scheduled.</div> : (
            <table>
              <thead><tr><th>Time</th><th>Patient</th><th>Service</th><th>{role === 'secretary' ? 'Dentist' : 'Branch'}</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id}>
                    <td>{fmtTime(a.startTime)}–{fmtTime(a.endTime)}</td>
                    <td>{a.patientName} <span className="muted">{a.patientNo}</span>{a.noContactInfo && <> <span className="badge warn">No contact info</span></>} <RiskBadge a={a} /></td>
                    <td>{a.serviceName}</td>
                    <td>{role === 'secretary' ? a.dentistName : (a.branchName || `Branch ${a.branchId}`)}</td>
                    <td><StatusBadge s={a.status} /></td>
                    <td>{actions(a)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {rows && mode === 'week' && (
        <>
          {rows.length === 0 && <div className="card"><div className="empty">No appointments scheduled.</div></div>}
          <div className="week">
            {days.map((d) => {
              const list = rows.filter((a) => a.date === d);
              return (
                <div key={d} className={`daycol ${d === today() ? 'today' : ''}`}>
                  <h4>{fmtDate(d).split(',')[0]} {d.slice(5)}</h4>
                  {list.length === 0 && <span className="muted">No appointments scheduled.</span>}
                  {list.map((a) => (
                    <div key={a.id} className={`chip ${a.status}`}>
                      <b>{fmtTime(a.startTime)}</b> {a.patientName}<br />
                      <span className="muted">{a.serviceName}{a.branchName ? ` · ${a.branchName}` : ''}</span>
                      {!['booked', 'scheduled'].includes(a.status) && <> · <StatusBadge s={a.status} /></>}
                      {a.riskLevel === 'high' && ['scheduled', 'booked', 'confirmed'].includes(a.status) && <> · <RiskBadge a={a} /></>}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

// ---------- patient search (UC-05) ----------
export function PatientSearch({ onSelect, actionLabel = 'Open' }: { onSelect: (p: Patient) => void; actionLabel?: string }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Patient[] | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    const t = setTimeout(() => {
      get<Patient[]>(`/patients?search=${encodeURIComponent(q)}`).then((r) => { setRows(r); setErr(''); }).catch((e) => setErr(errText(e)));
    }, 200);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div>
      <div className="field"><input placeholder="Search by full name, partial name, or Patient ID (e.g. P-000001)…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus /></div>
      <Msg kind="error">{err}</Msg>
      {rows && rows.length === 0 && <div className="empty">No matching patient record was found.</div>}
      {rows && rows.length > 0 && (
        <table>
          <thead><tr><th>ID</th><th>Name</th><th>Sex</th><th>Birthday</th><th>Age</th><th></th></tr></thead>
          <tbody>
            {rows.map((p) => {
              const expanded = expandedId === p.id;
              return (
                <Fragment key={p.id}>
                  <tr>
                    <td><b>{p.patientNo}</b></td>
                    <td>{p.lastName}, {p.firstName}{p.middleName ? ` ${p.middleName[0]}.` : ''} {p.incomplete && <span className="badge warn">Incomplete</span>}</td>
                    <td>{p.sex || '—'}</td>
                    <td>{p.birthday || '—'}</td>
                    <td>{age(p.birthday) ? `${age(p.birthday)} yrs` : '—'}</td>
                    <td>
                      <div className="row">
                        <button type="button" className="small secondary" onClick={() => setExpandedId(expanded ? null : p.id)}>{expanded ? 'Hide' : 'Preview'}</button>
                        <button type="button" className="small" onClick={() => onSelect(p)}>{actionLabel}</button>
                      </div>
                    </td>
                  </tr>
                  {expanded && (
                    <tr>
                      <td colSpan={6} style={{ background: '#F4F8FA' }}>
                        <div className="grid cols-3">
                          <div><span className="muted">Mobile:</span> {p.phone || '—'}</div>
                          <div><span className="muted">Email:</span> {p.email || '—'}</div>
                          <div><span className="muted">Address:</span> {p.address || '—'}</div>
                          <div><span className="muted">Allergies:</span> {p.allergies || 'None'}</div>
                          <div><span className="muted">Sex / Age:</span> {p.sex || '—'} / {age(p.birthday) || '—'}</div>
                          <div><span className="muted">Birthday:</span> {p.birthday || '—'}</div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
