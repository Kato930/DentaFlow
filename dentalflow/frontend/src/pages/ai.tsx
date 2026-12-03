import { FormEvent, useCallback, useEffect, useState } from 'react';
import { fmtStamp, get, openFile, post } from '../api';
import { errText, Msg } from '../components';

interface ChatTurn {
  id: number;
  sender: 'user' | 'ai';
  text: string;
  label?: string;
  fallback?: boolean;
  refused?: boolean;
  notice?: string;
}

interface ClinicReport {
  clinic: string;
  from: string | null;
  to: string | null;
  branchId: number | null;
  generatedAt: string;
  totalAppointments: number;
  completedCount: number;
  noShowCount: number;
  cancelledCount: number;
  lateCancellationCount: number;
  upcomingCount: number;
  highRiskUpcomingCount: number;
  attendanceRate: number;
  noShowRate: number;
  byBranch: {
    branchId: number;
    branchName: string;
    total: number;
    completed: number;
    noShows: number;
    cancelled: number;
    attendanceRate: number;
  }[];
}

const QUICK_PROMPTS = [
  'What are the clinic hours and branch addresses?',
  'Explain the cancellation and 24-hour late cancel policy.',
  'How do no-show risk scores and 48-hour reminders work?',
  'What is required for RA 10173 clinical record deletion?',
];

export function StaffAiReportsPage({ role }: { role: 'secretary' | 'dentist' }) {
  // ---- Staff AI Chatbot state ----
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      id: 0,
      sender: 'ai',
      label: 'AI-generated',
      text: 'Hello! I am the DentaFlow Clinic Staff Assistant. Ask me about clinic hours, branches, services, booking/cancellation policies, reminder rules, or RA 10173 procedures. I do not access patient PII or provide medical diagnoses/prescriptions.',
    },
  ]);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatErr, setChatErr] = useState('');
  const [fallbackNotice, setFallbackNotice] = useState('');

  const sendChat = async (question: string) => {
    const q = question.trim();
    if (!q || chatBusy) return;
    setChatErr('');
    setInput('');
    const userId = Date.now();
    setTurns((prev) => [...prev, { id: userId, sender: 'user', text: q }]);
    setChatBusy(true);
    try {
      const res = await post<{
        reply: string;
        label?: string;
        refused?: boolean;
        fallback?: boolean;
        notice?: string;
      }>('/ai/chat', { message: q });
      if (res.fallback && res.notice) setFallbackNotice(res.notice);
      else if (!res.fallback) setFallbackNotice('');
      setTurns((prev) => [
        ...prev,
        {
          id: userId + 1,
          sender: 'ai',
          text: res.reply,
          label: res.label || 'AI-generated',
          fallback: res.fallback,
          refused: res.refused,
          notice: res.notice,
        },
      ]);
    } catch (e) {
      setChatErr(errText(e));
    } finally {
      setChatBusy(false);
    }
  };

  const onSubmitChat = (e: FormEvent) => {
    e.preventDefault();
    void sendChat(input);
  };

  // ---- Clinic Performance Report state ----
  const [branches, setBranches] = useState<{ id: number; name: string }[]>([]);
  const [branchId, setBranchId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [report, setReport] = useState<ClinicReport | null>(null);
  const [repErr, setRepErr] = useState('');
  const [repBusy, setRepBusy] = useState(false);

  useEffect(() => {
    if (role === 'dentist') {
      get<{ id: number; name: string }[]>('/branches').then(setBranches).catch(() => undefined);
    }
  }, [role]);

  const queryString = useCallback(() => {
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (role === 'dentist' && branchId) params.set('branchId', branchId);
    const qs = params.toString();
    return qs ? `?${qs}` : '';
  }, [from, to, role, branchId]);

  const loadReport = useCallback(() => {
    setRepBusy(true);
    setRepErr('');
    get<ClinicReport>(`/reports/clinic${queryString()}`)
      .then(setReport)
      .catch((e) => setRepErr(errText(e)))
      .finally(() => setRepBusy(false));
  }, [queryString]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  return (
    <>
      <h1>AI Assistant &amp; Clinic Reports</h1>

      {/* Staff AI Chatbot (UC-06, REQ-22 to REQ-24) */}
      <div className="card ai-card">
        <div className="row between">
          <div className="row">
            <h2 style={{ margin: 0 }}>Clinic Staff AI Chatbot</h2>
            <span className="ai-badge">AI-generated · Zero PII</span>
          </div>
          <span className="muted">Clinic rules &amp; workflows only — no diagnoses or prescriptions</span>
        </div>

        {fallbackNotice && <Msg kind="warn">{fallbackNotice}</Msg>}
        <Msg kind="error">{chatErr}</Msg>

        <div className="quick-chips">
          {QUICK_PROMPTS.map((q) => (
            <button key={q} type="button" className="secondary" disabled={chatBusy} onClick={() => void sendChat(q)}>
              {q}
            </button>
          ))}
        </div>

        <div className="chat-log" aria-live="polite">
          {turns.map((t) => (
            <div key={t.id} className={`chat-msg ${t.sender}`}>
              {t.sender === 'ai' && (
                <div style={{ marginBottom: '.25rem', display: 'flex', gap: '.4rem', alignItems: 'center' }}>
                  <span className="badge">{t.label || 'AI-generated'}</span>
                  {t.fallback && <span className="badge warn">Offline reference fallback</span>}
                  {t.refused && <span className="badge bad">Clinical safety guard</span>}
                </div>
              )}
              <div>{t.text}</div>
            </div>
          ))}
          {chatBusy && <div className="chat-msg ai muted">Thinking…</div>}
        </div>

        <form onSubmit={onSubmitChat} className="row">
          <input
            style={{ flex: 1 }}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about clinic hours, services, cancellation policy, reminders, or RA 10173…"
            disabled={chatBusy}
          />
          <button disabled={chatBusy || !input.trim()}>{chatBusy ? 'Sending…' : 'Ask AI'}</button>
        </form>
      </div>

      {/* On-Demand Clinic Performance Report & PDF Export */}
      <div className="card">
        <div className="row between" style={{ marginBottom: '.8rem' }}>
          <div>
            <h2 style={{ margin: 0 }}>Clinic Performance Report</h2>
            {report && <span className="muted">Generated {fmtStamp(report.generatedAt)}</span>}
          </div>
          <div className="row">
            {role === 'dentist' && branches.length > 0 && (
              <select style={{ width: 'auto' }} aria-label="Branch" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                <option value="">All branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={String(b.id)}>{b.name}</option>
                ))}
              </select>
            )}
            <input type="date" style={{ width: 'auto' }} aria-label="From date" value={from} onChange={(e) => setFrom(e.target.value)} />
            <input type="date" style={{ width: 'auto' }} aria-label="To date" value={to} onChange={(e) => setTo(e.target.value)} />
            <button type="button" className="secondary small" onClick={loadReport} disabled={repBusy}>Refresh</button>
            <button
              type="button"
              onClick={() => openFile(`/reports/clinic/pdf${queryString()}`).catch((e) => setRepErr(errText(e)))}
            >
              Download PDF Report
            </button>
          </div>
        </div>

        <Msg kind="error">{repErr}</Msg>
        {!report ? (
          <p className="muted">Loading metrics…</p>
        ) : (
          <>
            <div className="grid cols-3" style={{ marginBottom: '1rem' }}>
              <div className="card"><div className="stat">{report.totalAppointments}</div><div className="muted">Total appointments</div></div>
              <div className="card"><div className="stat">{report.attendanceRate.toFixed(1)}%</div><div className="muted">Attendance rate ({report.completedCount} completed)</div></div>
              <div className="card"><div className="stat">{report.noShowCount}</div><div className="muted">No-shows ({report.noShowRate.toFixed(1)}%)</div></div>
              <div className="card"><div className="stat">{report.cancelledCount}</div><div className="muted">Cancelled ({report.lateCancellationCount} late &lt;24h)</div></div>
              <div className="card"><div className="stat">{report.upcomingCount}</div><div className="muted">Upcoming active visits</div></div>
              <div className="card"><div className="stat">{report.highRiskUpcomingCount}</div><div className="muted">High-risk upcoming visits</div></div>
            </div>

            <h3>Breakdown by branch</h3>
            {report.byBranch.length === 0 ? (
              <div className="empty">No branch metrics available.</div>
            ) : (
              <table>
                <thead>
                  <tr><th>Branch</th><th>Total</th><th>Completed</th><th>No-Shows</th><th>Cancelled</th><th>Attendance Rate</th></tr>
                </thead>
                <tbody>
                  {report.byBranch.map((b) => (
                    <tr key={b.branchId}>
                      <td><b>{b.branchName}</b></td>
                      <td>{b.total}</td>
                      <td>{b.completed}</td>
                      <td>{b.noShows}</td>
                      <td>{b.cancelled}</td>
                      <td><span className={`badge ${b.attendanceRate >= 80 ? 'confirmed' : 'warn'}`}>{b.attendanceRate.toFixed(1)}%</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </div>
    </>
  );
}
