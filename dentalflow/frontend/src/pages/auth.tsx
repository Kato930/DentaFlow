import { FormEvent, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { post } from '../api';
import { homeFor, useAuth } from '../auth';
import { errText, Msg } from '../components';
import { POLICY_VERSION, PolicyModal } from '../policy';

export function Login() {
  const { user, login } = useAuth();
  const nav = useNavigate();
  const loc = useLocation() as { state?: { from?: string; registered?: boolean } };
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to={homeFor(user.role)} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) { setErr('Please fill the required fields'); return; }
    setBusy(true); setErr('');
    try {
      const u = await login(email, password);
      nav(loc.state?.from && u.role === 'patient' ? loc.state.from : homeFor(u.role), { replace: true }); // TC-002: return to booking
    } catch (e2) { setErr(errText(e2)); } finally { setBusy(false); }
  };

  return (
    <div className="auth-wrap">
      <div className="brand">🦷 DentalFlow</div>
      <form className="card" onSubmit={submit}>
        <h2>Log in</h2>
        {loc.state?.registered && <Msg kind="ok">Registration Successful. Please log in.</Msg>}
        <Msg kind="error">{err}</Msg>
        <div className="field"><label className="req">Email</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" /></div>
        <div className="field"><label className="req">Password</label><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></div>
        <button disabled={busy} style={{ width: '100%' }}>{busy ? 'Logging in…' : 'Log in'}</button>
        <p className="muted" style={{ textAlign: 'center' }}>New patient? <Link to="/register">Create an account</Link></p>
        <p className="auth-foot"><Link to="/terms" className="policy-link">Terms and Conditions and Privacy Policy</Link></p>
        <div className="demo">
          Demo accounts — patient@dentalflow.test / Patient#123 · secretary@dentalflow.test / Secretary#123 · dentist1@dentalflow.test / Dentist#123
        </div>
      </form>
    </div>
  );
}

export function Register() {
  const nav = useNavigate();
  const [f, setF] = useState<Record<string, string>>({ sex: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [agree, setAgree] = useState(false);
  const [showPolicy, setShowPolicy] = useState(false);
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!agree) { setErr('Please agree to the Terms and Conditions and Privacy Policy to create an account.'); return; }
    for (const k of ['firstName', 'lastName', 'email', 'password', 'confirmPassword', 'birthday']) {
      if (!f[k]?.trim()) { setErr('Please fill in the required fields'); return; }
    }
    setBusy(true); setErr('');
    try { await post('/auth/register', { ...f, acceptedTerms: true, policyVersion: POLICY_VERSION }); nav('/login', { state: { registered: true } }); }
    catch (e2) { setErr(errText(e2)); } finally { setBusy(false); }
  };

  return (
    <div className="auth-wrap" style={{ maxWidth: 680 }}>
      <div className="brand">🦷 DentalFlow</div>
      <form className="card" onSubmit={submit}>
        <h2>Patient registration</h2>
        <Msg kind="error">{err}</Msg>
        <div className="form-grid">
          <div className="field"><label className="req">First name</label><input value={f.firstName || ''} onChange={set('firstName')} /></div>
          <div className="field"><label>Middle name</label><input value={f.middleName || ''} onChange={set('middleName')} /></div>
          <div className="field"><label className="req">Last name</label><input value={f.lastName || ''} onChange={set('lastName')} /></div>
          <div className="field"><label className="req">Birthday</label><input type="date" value={f.birthday || ''} onChange={set('birthday')} /></div>
          <div className="field"><label>Sex</label>
            <select value={f.sex} onChange={set('sex')}><option value="">—</option><option>Male</option><option>Female</option></select></div>
          <div className="field"><label>Mobile number</label><input value={f.phone || ''} onChange={set('phone')} /></div>
          <div className="field"><label className="req">Email</label><input type="email" value={f.email || ''} onChange={set('email')} /></div>
          <div className="field"><label>Address</label><input value={f.address || ''} onChange={set('address')} /></div>
          <div className="field"><label className="req">Password</label><input type="password" value={f.password || ''} onChange={set('password')} autoComplete="new-password" /></div>
          <div className="field"><label className="req">Confirm password</label><input type="password" value={f.confirmPassword || ''} onChange={set('confirmPassword')} autoComplete="new-password" /></div>
        </div>
        <div className="field"><label>Allergies</label><input value={f.allergies || ''} onChange={set('allergies')} /></div>
        <div className="field"><label>Medical history</label><textarea value={f.medicalHistory || ''} onChange={set('medicalHistory')} /></div>
        <p className="muted">Password: at least 8 characters with one uppercase letter, one number and one special character. Your data is protected under the Data Privacy Act (RA 10173).</p>
        <label className="agree-row">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>I agree to the <button type="button" className="policy-link" onClick={() => setShowPolicy(true)}>Terms and Conditions and Privacy Policy</button>.</span>
        </label>
        {showPolicy && <PolicyModal onClose={() => setShowPolicy(false)} />}
        <div className="row">
          <button disabled={busy || !agree}>{busy ? 'Submitting…' : 'Sign up'}</button>
          <Link to="/login">Back to log in</Link>
        </div>
      </form>
    </div>
  );
}
