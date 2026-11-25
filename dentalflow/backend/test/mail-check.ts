/**
 * Verifies the SMTP + reminder + no-show-risk features against a REAL SMTP server (a local one that
 * records what it receives) using its own throw-away database.   Run: npm run mailcheck
 */
import 'reflect-metadata';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';

const DB = path.join(os.tmpdir(), `mailcheck-${Date.now()}.sqlite`);
process.env.SQLITE_PATH = DB;
process.env.SMTP_HOST = '127.0.0.1';
process.env.SMTP_PORT = '2526';
process.env.SMTP_SECURE = 'false';
process.env.MAIL_FROM = 'DentaFlow <clinic@example.test>';
process.env.REMINDER_INTERVAL_MIN = '0';
process.env.CRON_SECRET = 'test-cron-secret';
delete process.env.DATABASE_URL;

import { SMTPServer } from 'smtp-server';
let pass = 0, fail = 0;
const check = (name: string, ok: boolean, extra?: any) => {
  if (ok) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra ?? ''); }
};

(async () => {
  const inbox: { to: string; body: string }[] = [];
  const smtp = new SMTPServer({
    authOptional: true, disabledCommands: ['STARTTLS'],
    onData(stream, session, cb) {
      let buf = '';
      stream.on('data', (c) => (buf += c));
      // undo quoted-printable line wrapping so long lines are not split in the middle of a word
      stream.on('end', () => { inbox.push({ to: session.envelope.rcptTo.map((r) => r.address).join(','), body: buf.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_m, h) => String.fromCharCode(parseInt(h, 16))) }); cb(); });
    },
  });
  await new Promise<void>((r) => smtp.listen(2526, '127.0.0.1', r));

  const { NestFactory } = await import('@nestjs/core');
  const { getRepositoryToken } = await import('@nestjs/typeorm');
  const { AppModule } = await import('../src/app.module');
  const { AppointmentsService } = await import('../src/appointments');
  const { PatientsService } = await import('../src/patients');
  const { RemindersService } = await import('../src/reminders/reminders.service');
  const { RiskService, riskFrom } = await import('../src/risk/risk.service');
  const { Appointment, User } = await import('../src/entities');
  const { allSlots, todayStr } = await import('../src/common');
  const { AuthService } = await import('../src/auth');
  const { DeletionService } = await import('../src/deletion/deletion.service');
  const { Patient, TreatmentNote, AuditLog } = await import('../src/entities');

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  const appts = app.get(AppointmentsService);
  const patients = app.get(PatientsService);
  const reminders = app.get(RemindersService);
  const risk = app.get(RiskService);
  const apptRepo: any = app.get(getRepositoryToken(Appointment));
  const userRepo: any = app.get(getRepositoryToken(User));
  const sec = await userRepo.findOne({ where: { email: 'secretary@dentalflow.test' } });
  const secUser = { id: sec.id, role: 'secretary' as const, email: sec.email, branchId: sec.branchId };
  const dentist = await userRepo.findOne({ where: { email: 'dentist1@dentalflow.test' } });
  const slots = allSlots();
  const day = (n: number) => { let d = new Date(Date.now() + 8 * 3600e3 + n * 86400e3); while (d.getUTCDay() === 0) d = new Date(+d + 86400e3); return d.toISOString().slice(0, 10); };
  const wait = () => new Promise((r) => setTimeout(r, 400));
  const base = (over: any) => ({ firstName: 'Mia', lastName: `Check${Date.now() % 100000}`, birthday: '1995-05-05', branchId: 1, address: 'X', phone: '0917', ...over });

  console.log('Risk score');
  check('new patient scores neutral 25 / low (REQ-14)', riskFrom(0, 0, 0).score === 25 && riskFrom(0, 0, 0).level === 'low');
  check('one miss in one visit is medium, not high', riskFrom(1, 0, 1).level === 'medium', riskFrom(1, 0, 1));
  check('two misses in two visits is high', riskFrom(2, 0, 2).level === 'high', riskFrom(2, 0, 2));
  check('clean history lowers the score', riskFrom(0, 0, 8).score < 15);

  console.log('Booking confirmation (REQ-03)');
  const p1: any = await patients.create(base({ email: 'mia@example.test' }), { force: true });
  const d1 = day(3);
  const a1: any = await appts.book(secUser, { patientId: p1.id, dentistId: dentist.id, serviceId: 1, date: d1, startTime: slots[1] });
  await wait();
  check('confirmation email reached the SMTP server', inbox.length === 1 && inbox[0].to === 'mia@example.test', inbox.map((m) => m.to));
  check('confirmation names the reference and the 24-hour reminder', /24 hours/.test(inbox[0]?.body) && inbox[0].body.includes(a1.reference));
  check('new patient scored neutral on the appointment', a1.riskScore === 25 && a1.riskLevel === 'low', [a1.riskScore, a1.riskLevel]);

  console.log('24-hour reminder (REQ-10, 12) and log (REQ-13)');
  const start = Date.parse(`${d1}T${slots[1]}:00+08:00`);
  let s = await reminders.runDue(start - 40 * 3600e3);
  check('nothing due 40 hours before a low-risk visit', s.checked === 1 && s.sent === 0, s);
  inbox.length = 0;
  s = await reminders.runDue(start - 23 * 3600e3); await wait();
  check('reminder sent 23 hours before', s.sent === 1 && inbox.length === 1, s);
  check('reminder has name, date, time and the clinic phone', /Mia/.test(inbox[0].body) && /0917-000-000\d/.test(inbox[0].body) && /\d{1,2}:\d{2} (AM|PM)/.test(inbox[0].body) && /20\d\d/.test(inbox[0].body));
  s = await reminders.runDue(start - 22 * 3600e3);
  check('a reminder is never sent twice', s.sent === 0 && inbox.length === 1, s);
  const log = await reminders.recentLog();
  check('mail log records confirmation and reminder as sent', log.filter((l) => l.status === 'sent').length >= 2 && log.some((l) => l.kind === 'reminder_24h'));

  console.log('48-hour reminder for high-risk (REQ-11)');
  const p2: any = await patients.create(base({ firstName: 'Rico', email: 'rico@example.test' }), { force: true });
  for (const n of [-20, -19]) {
    await apptRepo.save(apptRepo.create({ reference: `H-${n}-${Date.now()}`, patientId: p2.id, dentistId: dentist.id, serviceId: 1, branchId: 1, date: day(n), startTime: slots[0], endTime: '10:00', status: 'no_show', slotKey: `${dentist.id}|h${n}|${p2.id}` }));
  }
  const d2 = day(5);
  const a2: any = await appts.book(secUser, { patientId: p2.id, dentistId: dentist.id, serviceId: 1, date: d2, startTime: slots[2] });
  check('two no-shows make the appointment high risk', a2.riskLevel === 'high', [a2.riskScore, a2.riskLevel]);
  await wait();
  const conf2 = inbox.find((m) => m.to === 'rico@example.test');
  check('high-risk confirmation promises 48h and 24h reminders', !!conf2 && /48 hours/.test(conf2.body) && /24 hours/.test(conf2.body));
  inbox.length = 0;
  const start2 = Date.parse(`${d2}T${slots[2]}:00+08:00`);
  s = await reminders.runDue(start2 - 47 * 3600e3); await wait();
  check('extra reminder goes out 47 hours before', s.sent === 1 && inbox.some((m) => m.to === 'rico@example.test'), s);
  s = await reminders.runDue(start2 - 23 * 3600e3); await wait();
  check('standard 24-hour reminder still follows', s.sent === 1, s);

  console.log('No contact info and failures');
  const p3: any = await patients.create(base({ firstName: 'Noel', email: null, phone: null }), { force: true });
  const a3: any = await appts.book(secUser, { patientId: p3.id, dentistId: dentist.id, serviceId: 1, date: day(2), startTime: slots[3] });
  const start3 = Date.parse(`${a3.date}T${slots[3]}:00+08:00`);
  s = await reminders.runDue(start3 - 10 * 3600e3);
  check('patient without email is logged as no_contact, no crash', s.noContact === 1 && s.failed === 0, s);

  console.log('One run a day (REMINDER_SLACK_HOURS)');
  const p5: any = await patients.create(base({ firstName: 'Ana', email: 'ana@example.test' }), { force: true });
  const a5: any = await appts.book(secUser, { patientId: p5.id, dentistId: dentist.id, serviceId: 1, date: day(6), startTime: slots[0] });
  const start5 = Date.parse(`${a5.date}T${slots[0]}:00+08:00`);
  s = await reminders.runDue(start5 - 30 * 3600e3);
  check('30 hours ahead is not due without slack', s.sent === 0, s);
  process.env.REMINDER_SLACK_HOURS = '8';
  s = await reminders.runDue(start5 - 30 * 3600e3);
  check('with slack 8 the day-before reminder goes out in the morning run', s.sent === 1, s);
  delete process.env.REMINDER_SLACK_HOURS;

  console.log('Account deletion with OTP (UC-10)');
  const auth = app.get(AuthService); const deletion = app.get(DeletionService);
  const patientRepo: any = app.get(getRepositoryToken(Patient));
  const noteRepo: any = app.get(getRepositoryToken(TreatmentNote));
  const auditRepo: any = app.get(getRepositoryToken(AuditLog));
  const reg = async (first: string, email: string) => {
    await auth.register({ firstName: first, lastName: 'Del', email, password: 'Strong#123', confirmPassword: 'Strong#123', birthday: '1990-01-01', branchId: 1, acceptedTerms: true, policyVersion: '2026-11-25' } as any);
    const u: any = await userRepo.findOne({ where: { email } });
    return { id: u.id, role: 'patient' as const, email };
  };
  const lastCode = () => { const m = [...inbox].reverse().find((x) => /verification code/.test(x.body)); return m?.body.match(/\b(\d{6})\b/)?.[1] || ''; };
  const u1 = await reg('Dora', 'dora@example.test');
  const pat1: any = await patientRepo.findOne({ where: { userId: u1.id } });
  await noteRepo.save(noteRepo.create({ patientId: pat1.id, dentistId: dentist.id, diagnosis: 'Caries', procedure: 'Filling' }));
  const fut: any = await appts.book(secUser, { patientId: pat1.id, dentistId: dentist.id, serviceId: 1, date: day(9), startTime: slots[1] });
  inbox.length = 0;
  let st: any = await deletion.start(u1, { reason: 'Moving abroad' }); await wait();
  check('OTP email is sent to the account address', inbox.length === 1 && inbox[0].to === 'dora@example.test' && /^\d{6}$/.test(lastCode()), inbox.map((x) => x.to));
  check('status is awaiting_otp and the address is masked', st.status === 'awaiting_otp' && st.sentTo === 'd***@example.test', st);
  let threw = ''; try { await deletion.verify(u1, '123456'.replace(lastCode(), '654321')); } catch (e: any) { threw = e.message; }
  check('wrong code is refused and counted', /Incorrect code\. 4 tries left/.test(threw), threw);
  threw = ''; try { await deletion.resend(u1); } catch (e: any) { threw = e.message; }
  check('resend is blocked for 60 seconds', /wait/.test(threw), threw);
  const real = lastCode();
  st = await deletion.verify(u1, real); await wait();
  check('right code starts the 24-hour hold', st.status === 'pending' && !!st.executeAfter && Date.parse(st.executeAfter) - Date.now() > 23.9 * 3600e3, st);
  check('patient is told to stop using the account', inbox.some((x) => /held for 24 hours/.test(x.body)));
  threw = ''; try { await deletion.verify(u1, real); } catch (e: any) { threw = e.message; }
  check('the code cannot be used twice', /no deletion request waiting/.test(threw), threw);
  check('verified request appears in the secretary queue', (await deletion.listForStaff()).some((x: any) => x.patientId === pat1.id));
  let none = await reminders.runDue(Date.now() + 3600e3);
  check('nothing is deleted while the hold runs', none.deletions === 0 && !!(await userRepo.findOne({ where: { id: u1.id } })));
  inbox.length = 0;
  s = await reminders.runDue(Date.now() + 25 * 3600e3); await wait();
  check('after the hold the deletion runs', s.deletions === 1, s);
  const gone: any = await patientRepo.findOne({ where: { id: pat1.id } });
  check('login and personal details are removed', !(await userRepo.findOne({ where: { id: u1.id } })) && gone.firstName === 'Deleted' && gone.email === null && gone.userId === null);
  check('clinical notes are kept (legal retention)', (await noteRepo.count({ where: { patientId: pat1.id } })) === 1);
  check('future appointment was released', (await apptRepo.findOne({ where: { id: fut.id } })).status === 'cancelled');
  check('"deletion is going ahead" email was sent first', inbox.some((x) => x.to === 'dora@example.test' && /going ahead|being carried out/.test(x.body)));
  const acts = (await auditRepo.find({ where: { patientId: pat1.id } })).map((x: any) => x.action);
  check('audit log has request, verification and completion', ['deletion_requested', 'deletion_verified', 'deletion_completed'].every((x) => acts.includes(x)), acts);

  const u2 = await reg('Eli', 'eli@example.test');
  const pat2: any = await patientRepo.findOne({ where: { userId: u2.id } });
  await noteRepo.save(noteRepo.create({ patientId: pat2.id, dentistId: dentist.id, diagnosis: 'Gingivitis', procedure: 'Cleaning' }));
  const pdf = { fileName: 'affidavit.pdf', mime: 'application/pdf', data: Buffer.from('%PDF-1.4 test affidavit').toString('base64') };
  // Dental records need a signed affidavit: none, wrong type, fake content and oversize are all refused
  threw = ''; try { await deletion.start(u2, { reason: 'Privacy', includeClinicalRecords: true }); } catch (e: any) { threw = e.message; }
  check('deleting dental records without an affidavit is refused', /affidavit/i.test(threw), threw);
  threw = ''; try { await deletion.start(u2, { reason: 'Privacy', includeClinicalRecords: true, affidavit: { ...pdf, mime: 'text/html' } }); } catch (e: any) { threw = e.message; }
  check('affidavit must be PDF, JPG or PNG', /PDF, JPG or PNG/.test(threw), threw);
  threw = ''; try { await deletion.start(u2, { reason: 'Privacy', includeClinicalRecords: true, affidavit: { ...pdf, data: Buffer.from('<script>alert(1)</script>').toString('base64') } }); } catch (e: any) { threw = e.message; }
  check('a file that is not really a PDF is refused', /does not look like/.test(threw), threw);
  threw = ''; try { await deletion.start(u2, { reason: 'Privacy', includeClinicalRecords: true, affidavit: { ...pdf, data: Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(3 * 1024 * 1024)]).toString('base64') } }); } catch (e: any) { threw = e.message; }
  check('affidavit over 3 MB is refused', /too large/.test(threw), threw);
  await deletion.start(u2, { reason: 'Privacy', includeClinicalRecords: true, affidavit: pdf }); await wait();
  const req2: any = await deletion.verify(u2, lastCode());
  check('request records that an affidavit is attached', req2.hasAffidavit === true && req2.affidavitName === 'affidavit.pdf', req2);
  const stored = await deletion.affidavitFile(req2.id);
  check('secretary can read the stored affidavit back', stored.mime === 'application/pdf' && stored.data.toString().startsWith('%PDF-1.4 test'), stored.name);
  const secU = { id: sec.id, role: 'secretary' as const, email: sec.email };
  await deletion.decideClinical(secU, req2.id, true);
  await reminders.runDue(Date.now() + 25 * 3600e3);
  check('approved clinical request deletes the notes too', (await noteRepo.count({ where: { patientId: pat2.id } })) === 0);

  const u3 = await reg('Fay', 'fay@example.test');
  const pat3: any = await patientRepo.findOne({ where: { userId: u3.id } });
  await noteRepo.save(noteRepo.create({ patientId: pat3.id, dentistId: dentist.id, diagnosis: 'X', procedure: 'Y' }));
  await deletion.start(u3, { reason: 'Test', includeClinicalRecords: true, affidavit: pdf }); await wait();
  await deletion.verify(u3, lastCode());
  await reminders.runDue(Date.now() + 25 * 3600e3);
  check('clinical request without approval keeps the notes', (await noteRepo.count({ where: { patientId: pat3.id } })) === 1);

  // Account-only requests never need a file, and approval is impossible without one
  const u3b = await reg('Fern', 'fern@example.test');
  st = await deletion.start(u3b, { reason: 'Test' }); await wait();
  check('account-only deletion needs no affidavit', st.status === 'awaiting_otp' && st.hasAffidavit === false, st);
  await deletion.cancel(u3b);

  const u4 = await reg('Gus', 'gus@example.test');
  await deletion.start(u4, { reason: 'Test' }); await wait();
  await deletion.verify(u4, lastCode());
  st = await deletion.cancel(u4);
  await reminders.runDue(Date.now() + 25 * 3600e3);
  check('cancelled request is not executed', st.status === 'cancelled' && !!(await userRepo.findOne({ where: { id: u4.id } })));

  const u5 = await reg('Hal', 'hal@example.test');
  await deletion.start(u5, { reason: 'Test' }); await wait();
  for (let i = 0; i < 5; i++) { try { await deletion.verify(u5, '000000'); } catch { /* wrong */ } }
  threw = ''; try { await deletion.verify(u5, lastCode()); } catch (e: any) { threw = e.message; }
  check('five wrong codes lock the code until a new one is sent', /Too many wrong codes/.test(threw), threw);
  const rq: any = await (app.get(getRepositoryToken((await import('../src/entities')).DeletionRequest)) as any).findOne({ where: { patientId: (await patientRepo.findOne({ where: { userId: u5.id } })).id } });
  rq.otpSentAt = new Date(Date.now() - 120e3).toISOString(); rq.otpExpiresAt = new Date(Date.now() - 1000).toISOString();
  await (app.get(getRepositoryToken((await import('../src/entities')).DeletionRequest)) as any).save(rq);
  threw = ''; try { await deletion.verify(u5, '123456'); } catch (e: any) { threw = e.message; }
  check('an expired code is refused', /expired/.test(threw), threw);
  await deletion.resend(u5); await wait();
  st = await deletion.verify(u5, lastCode());
  check('resend gives a fresh working code', st.status === 'pending', st);

  smtp.close(); await new Promise((r) => setTimeout(r, 200));
  const p4: any = await patients.create(base({ firstName: 'Lia', email: 'lia@example.test' }), { force: true });
  const a4: any = await appts.book(secUser, { patientId: p4.id, dentistId: dentist.id, serviceId: 1, date: day(4), startTime: slots[0] });
  check('booking still succeeds when the SMTP server is down', !!a4.id);
  const start4 = Date.parse(`${a4.date}T${slots[0]}:00+08:00`);
  s = await reminders.runDue(start4 - 5 * 3600e3);
  check('failed send is counted, not thrown', s.failed === 1, s);
  const fresh: any = await apptRepo.findOne({ where: { id: a4.id } });
  check('failed reminder stays unsent so it is retried', fresh.reminder24SentAt === null);

  console.log('Slot-open alert (REQ-07)');
  const before = (await reminders.recentLog()).length;
  await appts.cancel(secUser, a4.id);
  const after = await reminders.recentLog();
  check('cancelling a future slot writes a slot_open entry for the secretary', after.length > before && after.some((l) => l.kind === 'slot_open' && l.toEmail === 'secretary@dentalflow.test'));

  await app.close();
  try { fs.unlinkSync(DB); } catch { /* ignore */ }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
