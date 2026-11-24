import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Appointment, Branch, Patient, Service, User } from '../entities';
import { MailService } from '../mail/mail.service';
import { ApptMail, confirmationMail, reminderMail, slotOpenMail } from '../mail/mail.templates';
import { startMs } from '../risk/risk.service';

/** Builds and sends the emails that belong to an appointment. */
@Injectable()
export class NotifyService {
  constructor(
    private mail: MailService,
    @InjectRepository(Patient) private patients: Repository<Patient>,
    @InjectRepository(User) private users: Repository<User>,
    @InjectRepository(Service) private services: Repository<Service>,
    @InjectRepository(Branch) private branches: Repository<Branch>,
  ) {}

  private async context(a: Appointment): Promise<{ patient: Patient | null; m: ApptMail }> {
    const [patient, dentist, service, branch] = await Promise.all([
      this.patients.findOne({ where: { id: a.patientId } }),
      this.users.findOne({ where: { id: a.dentistId } }),
      this.services.findOne({ where: { id: a.serviceId } }),
      this.branches.findOne({ where: { id: a.branchId } }),
    ]);
    return {
      patient,
      m: {
        patientName: patient ? `${patient.firstName} ${patient.lastName}` : 'Patient',
        date: a.date, time: a.startTime, reference: a.reference,
        serviceName: service?.name || 'Dental visit',
        dentistName: dentist ? `Dr. ${dentist.firstName} ${dentist.lastName}` : 'Your dentist',
        branchName: branch?.name || 'DentaFlow Dental Clinic',
        branchPhone: branch?.phone || 'the clinic',
      },
    };
  }

  /** REQ-03: booking confirmation that also says how often the patient will be reminded. */
  async confirmation(a: Appointment, updated = false) {
    const { patient, m } = await this.context(a);
    const c = confirmationMail(m, a.riskLevel === 'high', updated);
    return this.mail.send({ kind: 'confirmation', to: patient?.email, patientId: a.patientId, appointmentId: a.id, ...c });
  }

  /** REQ-10 / REQ-11 / REQ-12: reminder with name, date/time and the branch phone number. */
  async reminder(a: Appointment, hours: 24 | 48) {
    const { patient, m } = await this.context(a);
    const c = reminderMail(m, hours);
    return this.mail.send({ kind: hours === 24 ? 'reminder_24h' : 'reminder_48h', to: patient?.email, patientId: a.patientId, appointmentId: a.id, ...c });
  }

  /** REQ-07: tell the branch secretaries that a future slot just opened up. */
  async slotOpen(a: Appointment) {
    if (startMs(a.date, a.startTime) <= Date.now()) return;
    const { m } = await this.context(a);
    const secretaries = await this.users.find({ where: { role: 'secretary', branchId: a.branchId } });
    const c = slotOpenMail(m);
    for (const s of secretaries) {
      await this.mail.send({ kind: 'slot_open', to: s.email, appointmentId: a.id, ...c });
    }
  }
}
