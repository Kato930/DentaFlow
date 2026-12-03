import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AppModule } from './app.module';
import { allSlots, fromMin, toMin, CLINIC, todayStr, weekday } from './common';
import { Appointment, ApptStatus, Patient, Service, TreatmentNote, User } from './entities';
import { PatientsService } from './patients';
import { RiskService } from './risk/risk.service';

/**
 * Fills the database with presentation data relative to TODAY, so the demo always looks "live":
 * today's schedule, a cancelled slot (open), a no-show, a "No Contact Info" patient, treatment notes.
 *   npm run seed:demo           -> adds demo data once (skips if already added)
 *   npm run seed:demo -- --force -> adds it again (does not delete anything)
 */
function addDays(d: string, n: number) {
  const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10);
}
function nextOpenDay(d: string, step = 1) {
  let x = d;
  while (CLINIC.closedWeekdays.includes(weekday(x))) x = addDays(x, step);
  return x;
}

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const patientsSvc = app.get(PatientsService);
  const users = app.get<Repository<User>>(getRepositoryToken(User));
  const services = app.get<Repository<Service>>(getRepositoryToken(Service));
  const appts = app.get<Repository<Appointment>>(getRepositoryToken(Appointment));
  const notes = app.get<Repository<TreatmentNote>>(getRepositoryToken(TreatmentNote));
  const patients = app.get<Repository<Patient>>(getRepositoryToken(Patient));

  if (!(await users.count({ where: { role: 'dentist' } }))) {
    console.error('No dentists found. Start the API once first (it seeds the base accounts), or set SEED_DEMO=true in production.');
    await app.close(); process.exit(1);
  }
  const marker = await patients.findOne({ where: { email: 'maria.demo@example.com' } });
  if (marker && !process.argv.includes('--force')) {
    console.log('Demo data already exists. Use "npm run seed:demo -- --force" to add it again.');
    await app.close(); return;
  }

  const dentist1 = await users.findOne({ where: { email: 'dentist1@dentalflow.test' } });
  const dentist2 = await users.findOne({ where: { email: 'dentist2@dentalflow.test' } });
  const svc = await services.find();
  const S = (i: number) => svc[i % svc.length];
  const slots = allSlots();

  const suffix = marker ? ` ${Date.now() % 1000}` : ''; // keeps names unique when re-run with --force
  const mk = (firstName: string, lastName: string, bday: string, sex: string, extra: Partial<Patient> = {}) =>
    patientsSvc.create({
      firstName, lastName: lastName + suffix, birthday: bday, sex, branchId: 1, address: 'Dasmariñas, Cavite',
      allergies: 'None', medicalHistory: 'None', dentalHistory: 'Regular check-ups', dentalChart: {}, ...extra,
    }, { force: true });

  const maria = await mk('Maria', 'Santos', '1990-05-12', 'Female', { email: 'maria.demo@example.com', phone: '0917-111-2222', allergies: 'Penicillin', dentalChart: { '16': 'Co', '36': 'D', '18': 'XO', '55': 'X' }, religion: 'Catholic', nationality: 'Filipino', occupation: 'Teacher', medical: { q: { goodHealth: 'yes', tobacco: 'no', allergic: 'yes' }, detail: {}, allergies: ['Penicillin, Antibiotics'], conditions: [], pregnant: 'no', nursing: 'no', bloodType: 'O+', bloodPressure: '110/70' }, dentalExam: { examDate: '2026-10-01', xray: ['Panoramic'], perio: ['Gingivitis'], occlusion: [], appliances: [], tmd: [] } });
  const carlo = await mk('Carlo', 'Mendoza', '1985-09-30', 'Male', { email: 'carlo.demo@example.com', phone: '0918-222-3333', medicalHistory: 'Hypertension', dentalChart: { '46': 'JC' } });
  const liza = await mk('Liza', 'Ramos', '2000-01-18', 'Female', { email: 'liza.demo@example.com', phone: '0919-333-4444' });
  const noel = await mk('Noel', 'Bautista', '1972-11-03', 'Male', { address: null as any, email: null as any, phone: null as any, medicalHistory: 'Diabetes' }); // no contact info
  const joy = await mk('Joy', 'Villanueva', '1998-07-25', 'Female', { email: 'joy.demo@example.com', phone: '0920-444-5555', branchId: 2 });
  const ben = await mk('Ben', 'Aquino', '2008-02-14', 'Male', { email: 'ben.demo@example.com', phone: '0921-555-6666', dentalChart: { '11': 'D', '21': 'D' } });

  const today = nextOpenDay(todayStr());
  const tomorrow = nextOpenDay(addDays(today, 1));
  const dayAfter = nextOpenDay(addDays(tomorrow, 1));
  const lastDay = nextOpenDay(addDays(today, -1), -1);
  const earlier = nextOpenDay(addDays(today, -15), -1);
  let seq = 0;

  const add = async (p: Patient, d: User, date: string, slotIdx: number, status: ApptStatus, svcIdx: number) => {
    const startTime = slots[slotIdx];
    const active = status === 'booked' || status === 'confirmed';
    seq++;
    return appts.save(appts.create({
      reference: `APT-${date.replace(/-/g, '')}-D${Date.now() % 100000}${seq}`,
      patientId: p.id, dentistId: d.id, serviceId: S(svcIdx).id, branchId: d.branchId, date,
      startTime, endTime: fromMin(toMin(startTime) + CLINIC.slotMinutes), status,
      slotKey: active || status === 'completed' || status === 'no_show' ? `${d.id}|${date}|${startTime}` : null,
      cancelledAt: status === 'cancelled' ? new Date().toISOString() : null,
    }));
  };

  // past: history for the dentist/secretary to browse
  await add(maria, dentist1, lastDay, 0, 'completed', 3);
  await add(carlo, dentist1, lastDay, 1, 'no_show', 1);
  await add(liza, dentist1, lastDay, 2, 'completed', 0);
  await add(carlo, dentist1, earlier, 2, 'no_show', 0);   // second missed visit: Carlo becomes a high no-show risk
  await add(maria, dentist1, earlier, 3, 'completed', 1);
  // today (dentist 1, branch 1)
  await add(maria, dentist1, today, 0, 'completed', 3);
  await add(carlo, dentist1, today, 1, 'confirmed', 1);
  await add(noel, dentist1, today, 2, 'booked', 2);       // shows the "No contact info" flag
  await add(liza, dentist1, today, 3, 'cancelled', 0);    // today's cancellation (shows in the cancelled count)
  await add(ben, dentist1, today, 4, 'booked', 3);
  await add(joy, dentist2, today, 0, 'confirmed', 4);
  // next days
  await add(ben, dentist1, tomorrow, 0, 'booked', 3);
  await add(liza, dentist1, tomorrow, 2, 'confirmed', 1);
  await add(carlo, dentist1, tomorrow, 4, 'cancelled', 3); // future open slot, visible to the secretary
  await add(carlo, dentist1, dayAfter, 1, 'booked', 0);
  await add(maria, dentist1, dayAfter, 3, 'booked', 1);

  // score every upcoming appointment from the history above (REQ-08)
  const risk = app.get(RiskService);
  for (const a of await appts.createQueryBuilder('a').where("a.status IN ('booked','confirmed')").andWhere('a.date >= :t', { t: today }).getMany()) await risk.refresh(a);

  // treatment notes (stamped at different times so "newest first" is visible)
  const note = async (p: Patient, diagnosis: string, procedure: string, materials: string, nextSteps: string, daysAgo: number) => {
    const n = await notes.save(notes.create({ patientId: p.id, dentistId: dentist1.id, diagnosis, procedure, materials, nextSteps }));
    await notes.update(n.id, { createdAt: new Date(Date.now() - daysAgo * 86400000) });
  };
  await note(maria, 'Caries on tooth 16', 'Composite filling', 'Composite resin', 'Recall in 6 months', 120);
  await note(maria, 'Mild gingivitis', 'Oral prophylaxis', 'Prophy paste', 'Brush twice daily; floss', 20);
  await note(carlo, 'Fractured cusp tooth 46', 'Porcelain crown placement', 'Porcelain', 'Check bite in 2 weeks', 45);
  await note(ben, 'Early caries 11 and 21', 'Assessment, fluoride varnish', 'Fluoride varnish', 'Filling next visit', 7);

  console.log(`Demo data added.
  Today (${today}): 6 appointments, 1 cancelled today, and an open slot tomorrow at ${slots[4]} (Carlo Mendoza cancelled) (shown to the secretary as open), 1 "No Contact Info" patient (Noel Bautista).
  Log in as secretary@dentalflow.test / Secretary#123 and open the Dashboard.`);
  await app.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
