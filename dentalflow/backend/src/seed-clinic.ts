import 'dotenv/config';
import 'reflect-metadata';
import * as bcrypt from 'bcryptjs';
import * as path from 'path';
import { DataSource } from 'typeorm';
import { CLINIC, fromMin, toMin, todayStr, weekday } from './common';
import {
  ALL_ENTITIES,
  Appointment,
  ApptStatus,
  Branch,
  DentalChart,
  Patient,
  Service,
  TreatmentNote,
  User,
} from './entities';
import { riskFrom, startMs } from './risk/risk.service';

function addDays(d: string, n: number): string {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}

function nextOpenDay(d: string, step = 1): string {
  let x = d;
  while (CLINIC.closedWeekdays.includes(weekday(x))) x = addDays(x, step);
  return x;
}

export function createSeedDataSource(): DataSource {
  const config: any = process.env.DATABASE_URL
    ? {
        type: 'postgres',
        url: process.env.DATABASE_URL,
        ssl: { rejectUnauthorized: false },
        entities: ALL_ENTITIES,
        synchronize: process.env.DB_SYNC !== 'false',
      }
    : {
        type: 'sqljs',
        location: process.env.SQLITE_PATH || path.join(process.cwd(), 'dentalflow.sqlite'),
        autoSave: true,
        entities: ALL_ENTITIES,
        synchronize: true,
      };
  return new DataSource(config);
}

/**
 * Idempotent clinic seed script:
 * - 2 branches (Main Clinic & Satellite Clinic)
 * - 5 dental services
 * - 1 attending dentist / owner (across both branches)
 * - 2 secretaries (1 assigned to each branch)
 * - 5 sample patients with varied no-show risk scores (Low, Neutral, Medium, High, Incomplete/No-Contact)
 *   plus past & upcoming appointments, normalized dental_chart rows, and treatment notes.
 *
 * Safe to run multiple times: checks natural unique keys before inserting.
 */
export async function seedClinic(existingDs?: DataSource) {
  const ds = existingDs ?? createSeedDataSource();
  const shouldClose = !existingDs;
  if (!ds.isInitialized) await ds.initialize();

  try {
    const branchRepo = ds.getRepository(Branch);
    const serviceRepo = ds.getRepository(Service);
    const userRepo = ds.getRepository(User);
    const patientRepo = ds.getRepository(Patient);
    const apptRepo = ds.getRepository(Appointment);
    const chartRepo = ds.getRepository(DentalChart);
    const noteRepo = ds.getRepository(TreatmentNote);

    const hash = (pw: string) => bcrypt.hash(pw, 10);

    // 1. Branches (2)
    const ensureBranch = async (name: string, address: string, phone: string) => {
      let b = await branchRepo.findOne({ where: { name } });
      if (!b) b = await branchRepo.save(branchRepo.create({ name, address, phone }));
      return b;
    };
    const branch1 = await ensureBranch(
      'Branch 1 - Main Clinic',
      'Main St., Dasmariñas, Cavite',
      '0917-000-0001',
    );
    const branch2 = await ensureBranch(
      'Branch 2 - Satellite Clinic',
      'Second Ave., Imus, Cavite',
      '0917-000-0002',
    );

    // 2. Services (5)
    const serviceNames = [
      'Dental Consultation',
      'Oral Prophylaxis (Cleaning)',
      'Tooth Extraction',
      'Dental Filling',
      'Braces Adjustment',
    ];
    const services: Service[] = [];
    for (const name of serviceNames) {
      let s = await serviceRepo.findOne({ where: { name } });
      if (!s) s = await serviceRepo.save(serviceRepo.create({ name, durationMin: 60 }));
      services.push(s);
    }

    // 3. Staff: 1 Dentist (owner) + 2 Secretaries (1 per branch)
    const ensureUser = async (spec: {
      email: string;
      password: string;
      role: 'dentist' | 'secretary' | 'patient';
      firstName: string;
      lastName: string;
      branchId?: number;
      contactNumber?: string;
    }) => {
      let u = await userRepo.findOne({ where: { email: spec.email } });
      if (!u) {
        u = await userRepo.save(
          userRepo.create({
            email: spec.email,
            passwordHash: await hash(spec.password),
            role: spec.role,
            firstName: spec.firstName,
            lastName: spec.lastName,
            branchId: spec.branchId,
            contactNumber: spec.contactNumber ?? null,
            status: 'active',
            emailVerified: true,
          }),
        );
      }
      return u;
    };

    const dentist = await ensureUser({
      email: 'dentist@dentalflow.test',
      password: 'Dentist#123',
      role: 'dentist',
      firstName: 'Elena',
      lastName: 'Villanueva',
      branchId: branch1.id,
      contactNumber: '0917-100-0001',
    });

    // Assign dentist as owner of both branches
    if (branch1.userId !== dentist.id) {
      branch1.userId = dentist.id;
      await branchRepo.save(branch1);
    }
    if (branch2.userId !== dentist.id) {
      branch2.userId = dentist.id;
      await branchRepo.save(branch2);
    }

    const secretary1 = await ensureUser({
      email: 'secretary1@dentalflow.test',
      password: 'Secretary#123',
      role: 'secretary',
      firstName: 'Maria',
      lastName: 'Santos',
      branchId: branch1.id,
      contactNumber: '0917-100-0002',
    });

    const secretary2 = await ensureUser({
      email: 'secretary2@dentalflow.test',
      password: 'Secretary#123',
      role: 'secretary',
      firstName: 'Liza',
      lastName: 'Reyes',
      branchId: branch2.id,
      contactNumber: '0917-100-0003',
    });

    // 4. Five Sample Patients with Varied Risk Profiles
    const ensurePatient = async (spec: {
      patientNo: string;
      branchId: number;
      firstName: string;
      middleName?: string;
      lastName: string;
      sex: string;
      birthday: string;
      address: string | null;
      email: string | null;
      phone: string | null;
      bloodType?: string;
      allergies?: string;
      medicalHistory?: string;
      dentalHistory?: string;
      dentalChart: Record<string, string>;
      incomplete: boolean;
    }) => {
      let userId: number | null = null;
      if (spec.email) {
        const pu = await ensureUser({
          email: spec.email,
          password: 'Patient#123',
          role: 'patient',
          firstName: spec.firstName,
          lastName: spec.lastName,
          contactNumber: spec.phone ?? undefined,
        });
        userId = pu.id;
      }

      let p = await patientRepo.findOne({ where: { patientNo: spec.patientNo } });
      if (!p) {
        p = await patientRepo.save(
          patientRepo.create({
            patientNo: spec.patientNo,
            userId: userId ?? (null as any),
            branchId: spec.branchId,
            firstName: spec.firstName,
            middleName: spec.middleName ?? null,
            lastName: spec.lastName,
            sex: spec.sex,
            birthday: spec.birthday,
            address: spec.address ?? (null as any),
            email: spec.email ?? (null as any),
            phone: spec.phone ?? (null as any),
            bloodType: spec.bloodType ?? null,
            allergies: spec.allergies ?? 'None',
            medicalHistory: spec.medicalHistory ?? 'None',
            dentalHistory: spec.dentalHistory ?? 'Routine dental checkups',
            dentalChart: spec.dentalChart,
            termsAcceptedAt: new Date().toISOString(),
            policyVersion: '2026-11-25',
            incomplete: spec.incomplete,
          }),
        );
      }

      // Sync normalized dental_chart rows idempotently
      for (const [toothStr, condition] of Object.entries(spec.dentalChart)) {
        const toothNumber = Number(toothStr);
        const existingRow = await chartRepo.findOne({ where: { patientId: p.id, toothNumber } });
        if (!existingRow) {
          await chartRepo.save(
            chartRepo.create({
              patientId: p.id,
              userId,
              toothNumber,
              condition,
              updatedBy: dentist.id,
            }),
          );
        }
      }
      return p;
    };

    const pLow = await ensurePatient({
      patientNo: 'P-100001',
      branchId: branch1.id,
      firstName: 'Rafael',
      middleName: 'Cruz',
      lastName: 'Mendoza',
      sex: 'Male',
      birthday: '1990-04-15',
      address: 'Salitran II, Dasmariñas, Cavite',
      email: 'rafael.mendoza@dentalflow.test',
      phone: '0917-201-0001',
      bloodType: 'O+',
      allergies: 'None',
      medicalHistory: 'None',
      dentalHistory: 'Semi-annual prophylaxis since 2023',
      dentalChart: { '16': 'Co', '26': '✓' },
      incomplete: false,
    });

    const pNew = await ensurePatient({
      patientNo: 'P-100002',
      branchId: branch1.id,
      firstName: 'Camille',
      lastName: 'Bautista',
      sex: 'Female',
      birthday: '1997-08-22',
      address: 'Zone IV, Dasmariñas, Cavite',
      email: 'camille.bautista@dentalflow.test',
      phone: '0917-201-0002',
      bloodType: 'A+',
      allergies: 'Penicillin',
      medicalHistory: 'Asthma (mild)',
      dentalHistory: 'First visit to DentaFlow',
      dentalChart: { '11': 'D' },
      incomplete: false,
    });

    const pMed = await ensurePatient({
      patientNo: 'P-100003',
      branchId: branch2.id,
      firstName: 'Paolo',
      lastName: 'Aquino',
      sex: 'Male',
      birthday: '1986-11-05',
      address: 'Bayan Luma, Imus, Cavite',
      email: 'paolo.aquino@dentalflow.test',
      phone: '0918-201-0003',
      bloodType: 'B+',
      allergies: 'None',
      medicalHistory: 'Hypertension (controlled)',
      dentalHistory: 'Composite restoration 2024',
      dentalChart: { '36': 'D', '46': 'JC' },
      incomplete: false,
    });

    const pHigh = await ensurePatient({
      patientNo: 'P-100004',
      branchId: branch1.id,
      firstName: 'Carlo',
      lastName: 'Navarro',
      sex: 'Male',
      birthday: '1993-02-19',
      address: 'Paliparan III, Dasmariñas, Cavite',
      email: 'carlo.navarro@dentalflow.test',
      phone: '0919-201-0004',
      bloodType: 'AB+',
      allergies: 'Latex',
      medicalHistory: 'None',
      dentalHistory: 'Irregular attendance; orthodontic follow-up',
      dentalChart: { '18': 'XO', '47': 'D' },
      incomplete: false,
    });

    const pNoContact = await ensurePatient({
      patientNo: 'P-100005',
      branchId: branch2.id,
      firstName: 'Teresa',
      lastName: 'Dizon',
      sex: 'Female',
      birthday: '1978-06-30',
      address: null,
      email: null,
      phone: null,
      bloodType: 'O-',
      allergies: 'Aspirin',
      medicalHistory: 'Type 2 Diabetes',
      dentalHistory: 'Tooth extraction 2022',
      dentalChart: { '24': 'M' },
      incomplete: true,
    });

    // 5. Appointments across both branches (past history + upcoming)
    const today = nextOpenDay(todayStr());
    const tomorrow = nextOpenDay(addDays(today, 1));
    const inTwoDays = nextOpenDay(addDays(tomorrow, 1));
    const past1 = nextOpenDay(addDays(today, -3), -1);
    const past2 = nextOpenDay(addDays(today, -10), -1);
    const past3 = nextOpenDay(addDays(today, -20), -1);
    const past4 = nextOpenDay(addDays(today, -35), -1);
    const past5 = nextOpenDay(addDays(today, -50), -1);

    const ensureAppt = async (spec: {
      reference: string;
      patient: Patient;
      branch: Branch;
      service: Service;
      date: string;
      startTime: string;
      status: ApptStatus;
      lateCancel?: boolean;
    }) => {
      const existing = await apptRepo.findOne({ where: { reference: spec.reference } });
      if (existing) return existing;
      const isActive = ['scheduled', 'booked', 'confirmed'].includes(spec.status);
      const endTime = fromMin(toMin(spec.startTime) + CLINIC.slotMinutes);
      const cancelledAt =
        spec.status === 'cancelled'
          ? new Date(
              startMs(spec.date, spec.startTime) - (spec.lateCancel ? 4 : 48) * 3600_000,
            ).toISOString()
          : null;
      return apptRepo.save(
        apptRepo.create({
          reference: spec.reference,
          patientId: spec.patient.id,
          dentistId: dentist.id,
          serviceId: spec.service.id,
          branchId: spec.branch.id,
          appointmentTime: new Date(`${spec.date}T${spec.startTime}:00+08:00`).toISOString(),
          date: spec.date,
          startTime: spec.startTime,
          endTime,
          status: spec.status,
          slotKey: isActive ? `${dentist.id}|${spec.date}|${spec.startTime}` : null,
          cancelledAt,
          createdByUserId: dentist.id,
        }),
      );
    };

    // Low-risk patient (5 completed visits -> score ~11)
    await ensureAppt({ reference: 'APT-SEED-001', patient: pLow, branch: branch1, service: services[1], date: past5, startTime: '09:00', status: 'completed' });
    await ensureAppt({ reference: 'APT-SEED-002', patient: pLow, branch: branch1, service: services[0], date: past4, startTime: '09:00', status: 'completed' });
    await ensureAppt({ reference: 'APT-SEED-003', patient: pLow, branch: branch1, service: services[3], date: past3, startTime: '09:00', status: 'completed' });
    await ensureAppt({ reference: 'APT-SEED-004', patient: pLow, branch: branch1, service: services[1], date: past2, startTime: '09:00', status: 'completed' });
    await ensureAppt({ reference: 'APT-SEED-005', patient: pLow, branch: branch1, service: services[0], date: past1, startTime: '09:00', status: 'completed' });

    // Medium-risk patient (1 no_show + 1 completed -> score 33)
    await ensureAppt({ reference: 'APT-SEED-006', patient: pMed, branch: branch2, service: services[0], date: past3, startTime: '10:00', status: 'completed' });
    await ensureAppt({ reference: 'APT-SEED-007', patient: pMed, branch: branch2, service: services[3], date: past1, startTime: '10:00', status: 'no_show' });

    // High-risk patient (2 no_shows + 1 late cancellation -> score 50+)
    await ensureAppt({ reference: 'APT-SEED-008', patient: pHigh, branch: branch1, service: services[4], date: past3, startTime: '11:00', status: 'no_show' });
    await ensureAppt({ reference: 'APT-SEED-009', patient: pHigh, branch: branch1, service: services[4], date: past2, startTime: '11:00', status: 'no_show' });
    await ensureAppt({ reference: 'APT-SEED-010', patient: pHigh, branch: branch1, service: services[4], date: past1, startTime: '11:00', status: 'cancelled', lateCancel: true });

    // Upcoming appointments across both branches
    await ensureAppt({ reference: 'APT-SEED-011', patient: pLow, branch: branch1, service: services[1], date: tomorrow, startTime: '09:00', status: 'confirmed' });
    await ensureAppt({ reference: 'APT-SEED-012', patient: pNew, branch: branch1, service: services[0], date: tomorrow, startTime: '10:00', status: 'booked' });
    await ensureAppt({ reference: 'APT-SEED-013', patient: pHigh, branch: branch1, service: services[4], date: inTwoDays, startTime: '11:00', status: 'booked' });
    await ensureAppt({ reference: 'APT-SEED-014', patient: pMed, branch: branch2, service: services[3], date: tomorrow, startTime: '14:00', status: 'booked' });
    await ensureAppt({ reference: 'APT-SEED-015', patient: pNoContact, branch: branch2, service: services[2], date: inTwoDays, startTime: '15:00', status: 'booked' });

    // 6. Recompute and persist risk scores on all seeded patients & active appointments
    for (const p of [pLow, pNew, pMed, pHigh, pNoContact]) {
      const history = await apptRepo.find({ where: { patientId: p.id } });
      let noShows = 0;
      let completed = 0;
      let lateCancels = 0;
      for (const a of history) {
        if (a.status === 'no_show') noShows++;
        else if (a.status === 'completed') completed++;
        else if (
          a.status === 'cancelled' &&
          a.cancelledAt &&
          Date.parse(a.cancelledAt) > startMs(a.date, a.startTime) - 24 * 3600_000
        ) {
          lateCancels++;
        }
      }
      const r = riskFrom(noShows, lateCancels, completed + noShows);
      await patientRepo.update(p.id, {
        lateCancellationsCount: r.lateCancels,
        noShowRiskScore: r.score,
      });
      for (const a of history) {
        if (['scheduled', 'booked', 'confirmed'].includes(a.status)) {
          await apptRepo.update(a.id, { riskScore: r.score, riskLevel: r.level });
        }
      }
    }

    // 7. Sample Treatment Notes (idempotent by patientId + diagnosis)
    const ensureNote = async (p: Patient, diagnosis: string, procedure: string, materials: string, nextSteps: string) => {
      const exists = await noteRepo.findOne({ where: { patientId: p.id, diagnosis } });
      if (!exists) {
        await noteRepo.save(
          noteRepo.create({
            patientId: p.id,
            dentistId: dentist.id,
            diagnosis,
            procedure,
            materials,
            nextSteps,
          }),
        );
      }
    };
    await ensureNote(pLow, 'Mild plaque buildup on upper molars', 'Oral prophylaxis and polishing', 'Prophy paste, fluoride gel', 'Routine 6-month recall');
    await ensureNote(pMed, 'Occlusal caries on tooth 36', 'Composite resin restoration', 'Composite resin, bonding agent', 'Evaluate occlusion in 2 weeks');
    await ensureNote(pHigh, 'Impacted lower right third molar (tooth 48)', 'Panoramic radiograph assessment', 'Digital OPG', 'Schedule surgical extraction consultation');

    return {
      branches: [branch1.id, branch2.id],
      dentist: dentist.email,
      secretaries: [secretary1.email, secretary2.email],
      patients: [pLow.patientNo, pNew.patientNo, pMed.patientNo, pHigh.patientNo, pNoContact.patientNo],
    };
  } finally {
    if (shouldClose && ds.isInitialized) await ds.destroy();
  }
}

if (require.main === module) {
  seedClinic()
    .then((summary) => {
      console.log('DentaFlow clinic seed complete (idempotent):', JSON.stringify(summary, null, 2));
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
