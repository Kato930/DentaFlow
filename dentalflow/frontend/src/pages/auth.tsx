import { FormEvent, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { post } from '../api';
import { homeFor, useAuth } from '../auth';
import { errText, Msg } from '../components';
import { POLICY_VERSION, PolicyModal } from '../policy';

function BrandHeader() {
  return (
    <div className="brand">
      <img src="/dentaflow-logo.jpg" alt="DentaFlow" />
      <span className="brand-sub">Clinic Management System</span>
    </div>
  );
}

function PasswordInput({
  value,
  onChange,
  autoComplete,
  placeholder,
}: {
  value: string;
  onChange: (val: string) => void;
  autoComplete?: string;
  placeholder?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="pw-wrap">
      <input
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        placeholder={placeholder}
        style={{ paddingRight: '3.6rem' }}
      />
      <button type="button" className="pw-toggle" onClick={() => setShow((s) => !s)}>
        {show ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}

function PasswordRules({ password }: { password: string }) {
  const rules = [
    { ok: password.length >= 8, label: 'At least 8 characters' },
    { ok: /[A-Z]/.test(password), label: '1 uppercase letter' },
    { ok: /\d/.test(password), label: '1 number' },
    { ok: /[^A-Za-z0-9]/.test(password), label: '1 special character' },
  ];
  return (
    <ul className="pw-rules" aria-label="Password requirements">
      {rules.map((r) => (
        <li key={r.label} className={r.ok ? 'ok' : 'miss'}>
          {r.ok ? '✓' : '○'} {r.label}
        </li>
      ))}
    </ul>
  );
}

export function Login() {
  const { login, verifyRegistration, resendRegistrationOtp } = useAuth();
  const nav = useNavigate();
  const loc = useLocation() as {
    state?: { from?: string; registered?: boolean; verified?: boolean; reset?: boolean };
  };
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [needsVerify, setNeedsVerify] = useState(false);
  const [otp, setOtp] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setErr('Please fill the required fields');
      return;
    }
    setBusy(true);
    setErr('');
    setInfo('');
    try {
      const u = await login(email.trim(), password);
      nav(loc.state?.from && u.role === 'patient' ? loc.state.from : homeFor(u.role), { replace: true }); // TC-002
    } catch (e2) {
      const msg = errText(e2);
      setErr(msg);
      if (/verify your email/i.test(msg)) setNeedsVerify(true);
    } finally {
      setBusy(false);
    }
  };

  const verifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(otp.trim())) {
      setErr('Please enter the 6-digit verification code from your email.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const res = await verifyRegistration(email.trim(), otp.trim());
      setNeedsVerify(false);
      setOtp('');
      setInfo(res.message || 'Email verified. You can now log in.');
    } catch (e2) {
      setErr(errText(e2));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setBusy(true);
    setErr('');
    try {
      const res = await resendRegistrationOtp(email.trim());
      setInfo(res.message || 'A new verification code has been sent.');
    } catch (e2) {
      setErr(errText(e2));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <BrandHeader />
      <form className="card" onSubmit={needsVerify ? verifyOtp : submit}>
        <h2>{needsVerify ? 'Verify your email' : 'Log in'}</h2>
        {loc.state?.verified && <Msg kind="ok">Email verified successfully. Please log in.</Msg>}
        {loc.state?.registered && !loc.state?.verified && (
          <Msg kind="ok">Registration successful. Please check your email and log in.</Msg>
        )}
        {loc.state?.reset && <Msg kind="ok">Password reset successfully. Please log in with your new password.</Msg>}
        <Msg kind="ok">{info}</Msg>
        <Msg kind="error">{err}</Msg>

        {!needsVerify ? (
          <>
            <div className="field">
              <label className="req">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="username"
                placeholder="you@example.com"
              />
            </div>
            <div className="field">
              <label className="req">Password</label>
              <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" />
            </div>
            <button disabled={busy} style={{ width: '100%' }}>
              {busy ? 'Logging in…' : 'Log in'}
            </button>
            <div className="auth-links">
              <Link to="/register">Create patient account</Link>
              <Link to="/forgot-password">Forgot password?</Link>
            </div>
          </>
        ) : (
          <>
            <p className="muted">
              Enter the 6-digit code sent to <b>{email}</b>.
            </p>
            <div className="field">
              <label className="req">6-digit code</label>
              <input
                className="otp-input"
                maxLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
              />
            </div>
            <div className="row">
              <button disabled={busy} style={{ flex: 1 }}>
                {busy ? 'Verifying…' : 'Verify email'}
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={resend}>
                Resend code
              </button>
            </div>
            <p className="auth-foot">
              <button
                type="button"
                className="policy-link"
                onClick={() => {
                  setNeedsVerify(false);
                  setErr('');
                }}
              >
                Back to log in
              </button>
            </p>
          </>
        )}

        <p className="auth-foot">
          <Link to="/terms" className="policy-link">
            Terms and Conditions and Privacy Policy
          </Link>
        </p>
        <div className="demo">
          Demo accounts — rafael.mendoza@dentalflow.test / Patient#123 · secretary1@dentalflow.test / Secretary#123 ·
          dentist@dentalflow.test / Dentist#123
        </div>
      </form>
    </div>
  );
}

export function Register() {
  const { register, verifyRegistration, resendRegistrationOtp } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState<Record<string, string>>({ sex: '' });
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [agree, setAgree] = useState(false);
  const [showPolicy, setShowPolicy] = useState(false);
  const [step, setStep] = useState<'form' | 'otp'>('form');
  const [registeredEmail, setRegisteredEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const setVal = (k: string) => (val: string) => setF({ ...f, [k]: val });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!agree) {
      setErr('Please agree to the Terms and Conditions and Privacy Policy to create an account.');
      return;
    }
    for (const k of ['firstName', 'lastName', 'email', 'password', 'confirmPassword', 'birthday']) {
      if (!f[k]?.trim()) {
        setErr('Please fill in the required fields');
        return;
      }
    }
    if (!/^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/.test(f.password)) {
      setErr(
        'Password must be at least 8 characters containing one uppercase letter, one special character and at least one number',
      );
      return;
    }
    if (f.password !== f.confirmPassword) {
      setErr('Passwords do not match');
      return;
    }

    setBusy(true);
    setErr('');
    setInfo('');
    try {
      const res = await register({
        firstName: f.firstName.trim(),
        middleName: f.middleName?.trim() || undefined,
        lastName: f.lastName.trim(),
        email: f.email.trim(),
        password: f.password,
        confirmPassword: f.confirmPassword,
        birthday: f.birthday,
        sex: f.sex || undefined,
        phone: f.phone?.trim() || undefined,
        address: f.address?.trim() || undefined,
        allergies: f.allergies?.trim() || undefined,
        medicalHistory: f.medicalHistory?.trim() || undefined,
        acceptedTerms: true,
        policyVersion: POLICY_VERSION,
      });
      if (res.requiresVerification === false) {
        nav('/login', { state: { registered: true } });
        return;
      }
      setRegisteredEmail(res.email || f.email.trim().toLowerCase());
      setStep('otp');
      setCooldown(60);
      setInfo(res.message || 'We sent a 6-digit verification code to your email.');
    } catch (e2) {
      setErr(errText(e2));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(otp.trim())) {
      setErr('OTP must contain exactly 6 digits');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await verifyRegistration(registeredEmail, otp.trim());
      nav('/login', { state: { verified: true } });
    } catch (e2) {
      setErr(errText(e2));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setBusy(true);
    setErr('');
    try {
      const res = await resendRegistrationOtp(registeredEmail);
      setCooldown(60);
      setInfo(res.message || 'A new verification code has been sent.');
    } catch (e2) {
      setErr(errText(e2));
    } finally {
      setBusy(false);
    }
  };

  if (step === 'otp') {
    return (
      <div className="auth-wrap">
        <BrandHeader />
        <form className="card" onSubmit={verify}>
          <h2>Verify your email</h2>
          <Msg kind="ok">{info}</Msg>
          <Msg kind="error">{err}</Msg>
          <p className="muted">
            Enter the 6-digit verification code sent to <b>{registeredEmail}</b>. The code expires in 5 minutes.
          </p>
          <div className="field">
            <label className="req">Verification code</label>
            <input
              className="otp-input"
              maxLength={6}
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
              placeholder="000000"
              autoFocus
            />
          </div>
          <div className="row">
            <button disabled={busy} style={{ flex: 1 }}>
              {busy ? 'Verifying…' : 'Verify & continue'}
            </button>
            <button type="button" className="secondary" disabled={busy || cooldown > 0} onClick={resend}>
              {cooldown > 0 ? `Resend (${cooldown}s)` : 'Resend code'}
            </button>
          </div>
          <p className="auth-foot">
            <Link to="/login">Back to log in</Link>
          </p>
        </form>
      </div>
    );
  }

  return (
    <div className="auth-wrap" style={{ maxWidth: 680 }}>
      <BrandHeader />
      <form className="card" onSubmit={submit}>
        <h2>Patient registration</h2>
        <Msg kind="error">{err}</Msg>
        <div className="form-grid">
          <div className="field">
            <label className="req">First name</label>
            <input value={f.firstName || ''} onChange={set('firstName')} />
          </div>
          <div className="field">
            <label>Middle name</label>
            <input value={f.middleName || ''} onChange={set('middleName')} />
          </div>
          <div className="field">
            <label className="req">Last name</label>
            <input value={f.lastName || ''} onChange={set('lastName')} />
          </div>
          <div className="field">
            <label className="req">Birthday</label>
            <input type="date" value={f.birthday || ''} onChange={set('birthday')} />
          </div>
          <div className="field">
            <label>Sex</label>
            <select value={f.sex} onChange={set('sex')}>
              <option value="">—</option>
              <option>Male</option>
              <option>Female</option>
            </select>
          </div>
          <div className="field">
            <label>Mobile number</label>
            <input value={f.phone || ''} onChange={set('phone')} placeholder="09XX-XXX-XXXX" />
          </div>
          <div className="field">
            <label className="req">Email</label>
            <input type="email" value={f.email || ''} onChange={set('email')} />
          </div>
          <div className="field">
            <label>Address</label>
            <input value={f.address || ''} onChange={set('address')} />
          </div>
          <div className="field">
            <label className="req">Password</label>
            <PasswordInput value={f.password || ''} onChange={setVal('password')} autoComplete="new-password" />
          </div>
          <div className="field">
            <label className="req">Confirm password</label>
            <PasswordInput
              value={f.confirmPassword || ''}
              onChange={setVal('confirmPassword')}
              autoComplete="new-password"
            />
          </div>
        </div>
        <PasswordRules password={f.password || ''} />
        <div className="field">
          <label>Allergies</label>
          <input value={f.allergies || ''} onChange={set('allergies')} />
        </div>
        <div className="field">
          <label>Medical history</label>
          <textarea value={f.medicalHistory || ''} onChange={set('medicalHistory')} />
        </div>
        <p className="muted">Your personal and health information is protected under the Data Privacy Act (RA 10173).</p>
        <label className="agree-row">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>
            I agree to the{' '}
            <button type="button" className="policy-link" onClick={() => setShowPolicy(true)}>
              Terms and Conditions and Privacy Policy
            </button>
            .
          </span>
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

export function ForgotPassword() {
  const nav = useNavigate();
  const [step, setStep] = useState<'email' | 'reset'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  const sendCode = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setErr('Please enter your email address');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const res = await post<{ message: string }>('/auth/forgot-password', { email: email.trim() });
      setInfo(res.message);
      setStep('reset');
    } catch (e2) {
      setErr(errText(e2));
    } finally {
      setBusy(false);
    }
  };

  const reset = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code.trim())) {
      setErr('OTP must contain exactly 6 digits');
      return;
    }
    if (!/^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/.test(newPassword)) {
      setErr(
        'Password must be at least 8 characters containing one uppercase letter, one special character and at least one number',
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setErr('Passwords do not match');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await post('/auth/reset-password', {
        email: email.trim(),
        code: code.trim(),
        newPassword,
        confirmPassword,
      });
      nav('/login', { state: { reset: true } });
    } catch (e2) {
      setErr(errText(e2));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <BrandHeader />
      <form className="card" onSubmit={step === 'email' ? sendCode : reset}>
        <h2>Reset password</h2>
        <Msg kind="ok">{info}</Msg>
        <Msg kind="error">{err}</Msg>

        {step === 'email' ? (
          <>
            <p className="muted">Enter your account email and we will send you a 6-digit password reset code.</p>
            <div className="field">
              <label className="req">Email</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
            </div>
            <button disabled={busy} style={{ width: '100%' }}>
              {busy ? 'Sending code…' : 'Send reset code'}
            </button>
          </>
        ) : (
          <>
            <div className="field">
              <label className="req">6-digit code</label>
              <input
                className="otp-input"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
              />
            </div>
            <div className="field">
              <label className="req">New password</label>
              <PasswordInput value={newPassword} onChange={setNewPassword} autoComplete="new-password" />
            </div>
            <div className="field">
              <label className="req">Confirm new password</label>
              <PasswordInput value={confirmPassword} onChange={setConfirmPassword} autoComplete="new-password" />
            </div>
            <PasswordRules password={newPassword} />
            <button disabled={busy} style={{ width: '100%' }}>
              {busy ? 'Resetting…' : 'Reset password'}
            </button>
          </>
        )}

        <p className="auth-foot">
          <Link to="/login">← Back to log in</Link>
        </p>
      </form>
    </div>
  );
}
