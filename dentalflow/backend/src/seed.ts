import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { Branch, Patient, Service, User } from './entities';

/** Seeds demo clinic data on first run only (empty database). */
@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private log = new Logger('Seed');
  constructor(
    @InjectRepository(Branch) private branches: Repository<Branch>,
    @InjectRepository(Service) private services: Repository<Service>,
    @InjectRepository(User) private users: Repository<User>,
    @InjectRepository(Patient) private patients: Repository<Patient>,
  ) {}

  async onApplicationBootstrap() {
    // Demo accounts have public passwords: seed automatically in dev, but in production
    // only when SEED_DEMO=true is set explicitly (e.g. for the first UAT deploy).
    const allow = process.env.NODE_ENV !== 'production' || process.env.SEED_DEMO === 'true';
    if (!allow || (await this.users.count()) > 0) return;
    await this.branches.save([
      { name: 'Branch 1 - Main Clinic', address: 'Main St., Dasmariñas, Cavite', phone: '0917-000-0001' },
      { name: 'Branch 2 - Satellite Clinic', address: 'Second Ave., Dasmariñas, Cavite', phone: '0917-000-0002' },
    ]);
    await this.services.save([
      { name: 'Dental Consultation', durationMin: 60 },
      { name: 'Oral Prophylaxis (Cleaning)', durationMin: 60 },
      { name: 'Tooth Extraction', durationMin: 60 },
      { name: 'Dental Filling', durationMin: 60 },
      { name: 'Braces Adjustment', durationMin: 60 },
    ]);
    const hash = (p: string) => bcrypt.hash(p, 10);
    await this.users.save([
      { email: 'secretary@dentalflow.test', passwordHash: await hash('Secretary#123'), role: 'secretary', firstName: 'Maria', lastName: 'Secretary', branchId: 1 },
      { email: 'dentist1@dentalflow.test', passwordHash: await hash('Dentist#123'), role: 'dentist', firstName: 'Joseph', lastName: 'Dentist', branchId: 1 },
      { email: 'dentist2@dentalflow.test', passwordHash: await hash('Dentist#123'), role: 'dentist', firstName: 'Anna', lastName: 'Reyes', branchId: 2 },
    ]);
    const patientUser = await this.users.save({
      email: 'patient@dentalflow.test', passwordHash: await hash('Patient#123'), role: 'patient', firstName: 'Juan', lastName: 'Dela Cruz',
    });
    await this.patients.save([
      {
        patientNo: 'P-000001', userId: patientUser.id, branchId: 1, firstName: 'Juan', lastName: 'Dela Cruz', sex: 'Male',
        birthday: '1995-03-14', address: 'Dasmariñas, Cavite', email: 'patient@dentalflow.test', phone: '0917-123-4567',
        allergies: 'Penicillin', medicalHistory: 'None', dentalHistory: 'Cleaning 2025', dentalChart: { '16': 'Filled', '26': 'Cavity' }, incomplete: false,
      },
      {
        patientNo: 'P-000002', branchId: 1, firstName: 'Ana', middleName: 'Lopez', lastName: 'Santos', sex: 'Female',
        birthday: '1988-11-02', address: 'Imus, Cavite', email: null, phone: null, // no contact info -> dashboard flag
        allergies: 'None', medicalHistory: 'Hypertension', dentalHistory: 'Extraction 2022', dentalChart: {}, incomplete: true,
      },
      {
        patientNo: 'P-000003', branchId: 2, firstName: 'Pedro', lastName: 'Garcia', sex: 'Male',
        birthday: '2001-07-21', address: 'Bacoor, Cavite', email: 'pedro@example.com', phone: '0918-555-0000',
        allergies: 'None', medicalHistory: 'None', dentalHistory: 'None', dentalChart: {}, incomplete: false,
      },
    ] as any);
    this.log.log('Seeded demo data. Logins: secretary@dentalflow.test / Secretary#123, dentist1@dentalflow.test / Dentist#123, patient@dentalflow.test / Patient#123');
  }
}
