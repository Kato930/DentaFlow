/* End-to-end smoke test against a running API. Run: npm run smoke (API on :3000) */
const BASE = process.env.API || 'http://localhost:3000/api';
let pass = 0, fail = 0;

async function call(method: string, path: string, body?: any, token?: string) {
  const r = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json: any = null;
  try { json = await r.json(); } catch { /* empty */ }
  return { status: r.status, json };
}
function check(name: string, cond: boolean, extra?: any) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
const OFFSET = 5 + Math.floor(Math.random() * 600); // fresh dates each run so reruns don't collide
function futureDate(n: number) {
  // n-th non-Sunday day after a random start, so different n always give different dates
  const d = new Date(Date.now() + 8 * 3600 * 1000 + OFFSET * 86400000);
  let left = n;
  while (left > 0) { d.setUTCDate(d.getUTCDate() + 1); if (d.getUTCDay() !== 0) left--; }
  while (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

(async () => {
  const stamp = Date.now();
  console.log('Auth / registration (UC-01, UC-02)');
  let r = await call('POST', '/auth/register', { firstName: 'T', lastName: 'NoTerms', email: `n${stamp}@x.com`, password: 'Strong#123', confirmPassword: 'Strong#123', birthday: '1990-01-01' });
  check('registration needs agreement to the Terms and Privacy Policy', r.status === 400 && /agree/i.test(JSON.stringify(r.json)), r.json);
  r = await call('POST', '/auth/register', { firstName: 'T', lastName: 'Weak', email: `w${stamp}@x.com`, password: 'weak', confirmPassword: 'weak', birthday: '1990-01-01', acceptedTerms: true });
  check('weak password rejected', r.status === 400, r.json);
  const email = `p${stamp}@example.com`;
  r = await call('POST', '/auth/register', { firstName: 'Test', lastName: `Patient${stamp}`, email, password: 'Strong#123', confirmPassword: 'Strong#123', birthday: '1992-02-02', phone: '0917', acceptedTerms: true, policyVersion: '2026-11-25' });
  check('patient registers', r.status === 201 && r.json.message === 'Registration Successful', r.json);
  r = await call('POST', '/auth/login', { email, password: 'nope' });
  check('invalid login rejected', r.status === 401);
  r = await call('POST', '/auth/login', { email, password: 'Strong#123' });
  check('patient logs in', r.status === 201 && !!r.json.token);
  const pat = r.json.token;
  const sec = (await call('POST', '/auth/login', { email: 'secretary@dentalflow.test', password: 'Secretary#123' })).json.token;
  const den = (await call('POST', '/auth/login', { email: 'dentist1@dentalflow.test', password: 'Dentist#123' })).json.token;
  check('secretary + dentist login', !!sec && !!den);

  console.log('Booking (TC-001..006)');
  r = await call('GET', '/appointments/mine');
  check('TC-002 unauthenticated blocked', r.status === 401);
  const dentists = (await call('GET', '/dentists?branchId=1', undefined, pat)).json;
  const services = (await call('GET', '/services', undefined, pat)).json;
  const dentistId = dentists[0].id, serviceId = services[0].id;
  const date = futureDate(3);
  let slots = (await call('GET', `/slots?dentistId=${dentistId}&date=${date}`, undefined, pat)).json;
  check('slots listed', slots.slots.length > 0 && slots.slots.some((s: any) => s.available));
  const time = slots.slots.find((s: any) => s.available).time;
  r = await call('POST', '/appointments', { dentistId, date, startTime: time }, pat);
  check('missing service prompts', r.status === 400, r.json);
  r = await call('POST', '/appointments', { dentistId, serviceId, date, startTime: time }, pat);
  check('TC-001 patient books slot', r.status === 201 && r.json.status === 'booked', r.json);
  const apptId = r.json.id;
  slots = (await call('GET', `/slots?dentistId=${dentistId}&date=${date}`, undefined, pat)).json;
  check('booked slot now unavailable', slots.slots.find((s: any) => s.time === time).available === false);
  r = await call('POST', '/appointments', { dentistId, serviceId, date, startTime: time }, pat);
  check('TC-004 double booking blocked', r.status === 409, r.json);

  console.log('Secretary management (TC-006, 011, 013)');
  const dash = (await call('GET', '/dashboard', undefined, sec)).json;
  check('dashboard loads incl. no-contact list', Array.isArray(dash.noContactInfo));
  r = await call('PATCH', `/appointments/${apptId}/status`, { status: 'confirmed' }, sec);
  check('secretary confirms', r.status === 200 && r.json.status === 'confirmed', r.json);
  r = await call('POST', `/appointments/${apptId}/cancel`, undefined, sec);
  check('cancel frees slot', r.status === 201 && r.json.status === 'cancelled');
  const open = (await call('GET', `/appointments/open-slots?date=${date}`, undefined, sec)).json;
  check('freed slot is listed as open', open.some((a: any) => a.id === apptId), open);
  const freed = (await call('GET', `/slots?dentistId=${dentistId}&date=${date}`, undefined, sec)).json;
  check('open slots view: the freed time is available again', freed.slots.find((s: any) => s.time === time).available === true);
  r = await call('POST', '/appointments', { patientId: 1, dentistId, serviceId, date, startTime: time }, sec);
  check('secretary cannot book for a patient', r.status === 403, r.json);
  r = await call('POST', `/appointments/${apptId}/reassign`, { patientId: 1 }, sec);
  check('assigning a slot to a patient is gone', r.status === 404, r.json);
  r = await call('PATCH', `/appointments/${apptId}/reschedule`, { date, startTime: '99:99' }, sec);
  check('invalid slot rejected', r.status === 400);
  const upcoming = (await call('GET', `/appointments?from=${futureDate(1)}&to=${futureDate(60)}`, undefined, sec)).json;
  check('secretary sees reminder status on upcoming appointments', Array.isArray(upcoming) && upcoming.every((a: any) => 'reminder24SentAt' in a));

  console.log('Patient reschedule & own-data scope');
  r = await call('POST', '/appointments', { dentistId, serviceId, date: futureDate(4), startTime: time }, pat);
  const a2 = r.json.id;
  r = await call('PATCH', `/appointments/${a2}/reschedule`, { date: futureDate(5), startTime: time }, pat);
  check('patient reschedules', r.status === 200 && r.json.date === futureDate(5), r.json);
  // a second patient books; the first patient must not be able to cancel it
  const email2 = `q${stamp}@example.com`;
  await call('POST', '/auth/register', { firstName: 'Other', lastName: `Patient${stamp}`, email: email2, password: 'Strong#123', confirmPassword: 'Strong#123', birthday: '1993-03-03', phone: '0918', acceptedTerms: true });
  const pat2 = (await call('POST', '/auth/login', { email: email2, password: 'Strong#123' })).json.token;
  const other = futureDate(3);
  const otherTime = (await call('GET', `/slots?dentistId=${dentistId}&date=${other}`, undefined, pat2)).json.slots.find((x: any) => x.available).time;
  const theirs = await call('POST', '/appointments', { dentistId, serviceId, date: other, startTime: otherTime }, pat2);
  r = await call('POST', `/appointments/${theirs.json.id}/cancel`, undefined, pat);
  check('patient cannot touch others appointment', r.status === 403, r.json);
  r = await call('GET', '/patients', undefined, pat);
  check('TC-016 patient denied staff patient list (403)', r.status === 403);
  r = await call('GET', '/patients/me', undefined, pat);
  check('patient sees own profile', r.status === 200 && r.json.firstName === 'Test');

  console.log('Patient records (TC-017..019, 026..028)');
  r = await call('GET', '/patients?search=zzzznotfound', undefined, sec);
  check('TC-018 no match returns empty', r.status === 200 && r.json.length === 0);
  r = await call('POST', '/patients', { firstName: 'Lara', lastName: `New${stamp}`, birthday: '1999-09-09', address: 'X', phone: '0999' }, sec);
  check('TC-026 secretary creates patient', r.status === 201 && /^P-\d{6}$/.test(r.json.patientNo), r.json);
  const newId = r.json.id;
  r = await call('POST', '/patients', { firstName: 'Lara', lastName: `New${stamp}`, birthday: '1999-09-09' }, sec);
  check('TC-027 duplicate detected', r.status === 409, r.json);
  r = await call('POST', '/patients', { firstName: '', lastName: 'X' }, sec);
  check('TC-028 validation errors', r.status === 400);
  r = await call('PATCH', `/patients/${newId}`, { religion: 'Catholic', nationality: 'Filipino', guardianName: 'Ana New', dentalChart: { '11': 'D' } }, sec);
  check('PDA information record fields saved', r.status === 200 && r.json.religion === 'Catholic' && r.json.guardianName === 'Ana New', r.json);
  check('chart cannot be changed through the profile route', !r.json.dentalChart || !r.json.dentalChart['11'], r.json.dentalChart);
  r = await call('PATCH', `/patients/${newId}`, { dentalChart: {} }, den);
  check('dentist cannot edit profile', r.status === 403);

  console.log('PDA dental chart, medical history and consent');
  r = await call('PATCH', `/patients/${newId}/clinical`, { dentalChart: { '16': 'D Am', '55': 'X', '36': '✓', '48': 'xo' } }, den);
  check('dentist fills the chart (permanent + temporary teeth, legend codes)', r.status === 200 && r.json.dentalChart['16'] === 'D Am' && r.json.dentalChart['55'] === 'X' && r.json.dentalChart['48'] === 'XO', r.json);
  r = await call('PATCH', `/patients/${newId}/clinical`, { dentalChart: { '16': 'Cavity' } }, sec);
  check('words that are not PDA legend codes are refused', r.status === 400, r.json);
  r = await call('PATCH', `/patients/${newId}/clinical`, { dentalChart: { '99': 'D' } }, sec);
  check('tooth numbers off the chart are refused', r.status === 400, r.json);
  r = await call('PATCH', `/patients/${newId}/clinical`, { dentalExam: { examDate: '2026-11-25', xray: ['Panoramic'], perio: ['Gingivitis'], occlusion: ['Overbite'], appliances: ['Orthodontic'], tmd: ['Clicking'] } }, sec);
  check('secretary records the examination sections', r.status === 200 && r.json.dentalExam.perio[0] === 'Gingivitis', r.json);
  r = await call('PATCH', `/patients/${newId}/clinical`, { dentalExam: { perio: ['Made up'] } }, sec);
  check('exam options must come from the template', r.status === 400, r.json);
  r = await call('PATCH', `/patients/${newId}/clinical`, { medical: { q: { goodHealth: 'yes', tobacco: 'no' }, allergies: ['Latex', 'Aspirin'], conditions: ['Diabetes', 'Asthma'], bloodType: 'O+', bloodPressure: '120/80' } }, den);
  check('medical history saved and summaries synced', r.status === 200 && r.json.allergies === 'Latex, Aspirin' && r.json.medicalHistory === 'Diabetes, Asthma', r.json);
  r = await call('PATCH', `/patients/${newId}/clinical`, { medical: { q: { goodHealth: 'maybe' } } }, sec);
  check('medical questions accept only Yes or No', r.status === 400, r.json);
  r = await call('PATCH', `/patients/${newId}/clinical`, { consent: { understood: true, signedBy: 'Lara New', signerRole: 'Patient', signedAt: '2026-11-25', initials: ['Dentures'] } }, sec);
  check('consent cannot be marked signed until every paragraph is initialed', r.status === 400, r.json);
  const allSections = ['Treatment to be done', 'Drugs & medications', 'Changes in treatment plan', 'Radiograph', 'Removal of teeth', 'Crowns (caps) & bridges', 'Endodontics (root canal)', 'Periodontal disease', 'Fillings', 'Dentures'];
  r = await call('PATCH', `/patients/${newId}/clinical`, { consent: { understood: true, signedBy: 'Lara New', signerRole: 'Patient', signedAt: '2026-11-25', initials: allSections, dentistName: 'Dr. Joseph Dentist', dentistSigned: true } }, sec);
  check('consent recorded as signed', r.status === 200 && r.json.consent.understood === true && r.json.consent.initials.length === 10, r.json);
  r = await call('PATCH', `/patients/${newId}/clinical`, { dentalChart: { '11': 'D' } }, pat);
  check('patients cannot use the clinical record route', r.status === 403, r.json);
  r = await call('GET', `/patients/${newId}`, undefined, den);
  check('dentist can read the whole PDA record', r.status === 200 && r.json.consent && r.json.medical && r.json.dentalExam, Object.keys(r.json));

  console.log('Treatment notes (TC-023..025) + schedule (TC-029..030)');
  r = await call('POST', `/patients/${newId}/notes`, { diagnosis: '', procedure: '' }, den);
  check('TC-025 incomplete note rejected', r.status === 400);
  r = await call('POST', `/patients/${newId}/notes`, { diagnosis: 'Caries 11', procedure: 'Composite filling', materials: 'Composite', nextSteps: 'Recall 6mo' }, den);
  check('TC-023 dentist saves note', r.status === 201 && !!r.json.createdAt, r.json);
  r = await call('POST', `/patients/99999/notes`, { diagnosis: 'a', procedure: 'b' }, den);
  check('TC-024 note blocked for missing patient', r.status === 404);
  r = await call('POST', `/patients/${newId}/notes`, { diagnosis: 'a', procedure: 'b' }, sec);
  check('secretary cannot record clinical notes', r.status === 403);
  await call('POST', `/patients/${newId}/notes`, { diagnosis: 'Second', procedure: 'Cleaning' }, den);
  const rec = (await call('GET', `/patients/${newId}`, undefined, den)).json;
  check('notes newest first', rec.notes.length === 2 && rec.notes[0].diagnosis === 'Second');
  const sched = (await call('GET', `/appointments?date=${date}`, undefined, den)).json;
  check('TC-029 dentist sees schedule in time order', Array.isArray(sched) && sched.every((a: any, i: number, arr: any[]) => i === 0 || arr[i - 1].startTime <= a.startTime));
  const empty = (await call('GET', `/appointments?date=${futureDate(60)}`, undefined, den)).json;
  check('TC-030 empty day returns empty list', Array.isArray(empty) && empty.length === 0);

  console.log('Account deletion with OTP (UC-10)');
  r = await call('POST', '/patients/me/deletion-request', { includeClinicalRecords: true }, pat);
  check('deleting dental records requires an affidavit', r.status === 400 && /affidavit/i.test(JSON.stringify(r.json)), r.json);
  r = await call('POST', '/patients/me/deletion-request', {}, pat);
  check('patient starts a deletion request (code is emailed)', r.status === 201 && r.json.status === 'awaiting_otp' && /\*\*\*@/.test(r.json.sentTo), r.json);
  r = await call('POST', '/patients/me/deletion-request/verify', { otp: '000000' }, pat);
  check('wrong code is rejected', r.status === 400, r.json);
  r = await call('POST', '/patients/me/deletion-request/resend', undefined, pat);
  check('resend is rate limited', r.status === 400, r.json);
  const dr = (await call('GET', '/deletion-requests', undefined, sec)).json;
  check('unverified request is not in the secretary queue', Array.isArray(dr) && !dr.some((x: any) => x.patientName.startsWith('Test Patient')));
  r = await call('GET', '/patients/me/deletion-request', undefined, pat);
  check('patient can read the request status', r.status === 200 && r.json.status === 'awaiting_otp');
  r = await call('GET', '/patients/me/deletion-request', undefined, sec);
  check('staff cannot use the patient deletion endpoints', r.status === 403);
  r = await call('POST', '/patients/me/deletion-request/cancel', undefined, pat);
  check('patient cancels the request', r.status === 201 && r.json.status === 'cancelled');

  console.log('Reminders, no-show risk and email log (SMTP phase)');
  r = await call('POST', '/appointments', { dentistId, serviceId, date: futureDate(8), startTime: time }, pat);
  check('patient booking response hides the no-show score', r.status === 201 && r.json.riskScore === undefined && r.json.riskLevel === undefined, r.json);
  const rem = r.json.id;
  const mineList = (await call('GET', '/appointments/mine', undefined, pat)).json;
  check('patient list hides risk and reminder fields', mineList.every((x: any) => x.riskScore === undefined && x.reminder24SentAt === undefined));
  r = await call('POST', `/appointments/${rem}/confirm`, undefined, pat);
  check('patient confirms attendance', r.status === 201 && r.json.status === 'confirmed', r.json);
  r = await call('POST', `/appointments/${rem}/confirm`, undefined, sec);
  check('secretary cannot use the patient confirm endpoint', r.status === 403);
  const staffView = (await call('GET', `/appointments?date=${futureDate(8)}`, undefined, sec)).json;
  check('staff see the risk score (new patient = neutral 25, low)', staffView.some((x: any) => x.id === rem && x.riskScore === 25 && x.riskLevel === 'low'), staffView.map((x: any) => [x.id, x.riskScore]));
  r = await call('GET', '/reminders/log', undefined, sec);
  check('secretary reads the email log (confirmation logged)', r.status === 200 && r.json.some((m: any) => m.kind === 'confirmation'), r.json?.slice?.(0, 2));
  r = await call('GET', '/reminders/log', undefined, pat);
  check('patient cannot read the email log', r.status === 403);
  r = await call('GET', '/mail/status', undefined, sec);
  check('secretary can check the SMTP status', r.status === 200 && typeof r.json.ok === 'boolean', r.json);
  r = await call('GET', '/mail/status', undefined, pat);
  check('patient cannot use the mail admin endpoints', r.status === 403);
  r = await call('POST', '/mail/test', { to: 'not-an-email' }, sec);
  check('mail test rejects a bad address', r.status === 400);
  r = await call('POST', '/reminders/run', undefined, sec);
  check('secretary can run due reminders', r.status === 201 && typeof r.json.checked === 'number', r.json);
  r = await call('GET', '/jobs/reminders');
  check('cron endpoint refuses a call without the secret', r.status === 401 || r.status === 503, r.status);
  if (process.env.CRON_SECRET) {
    const rr = await fetch(BASE + '/jobs/reminders', { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } });
    check('cron endpoint accepts the secret', rr.status === 200, rr.status);
  }
  const dash2 = (await call('GET', '/dashboard', undefined, sec)).json;
  check('dashboard has high-risk and awaiting-response lists', Array.isArray(dash2.highRisk) && Array.isArray(dash2.awaitingResponse) && typeof dash2.mailFailedLast24h === 'number');

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
