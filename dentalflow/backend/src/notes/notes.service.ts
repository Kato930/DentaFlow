import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Appointment, Patient, TreatmentNote, User } from '../entities';

@Injectable()
export class NotesService {
  constructor(
    @InjectRepository(TreatmentNote) private notes: Repository<TreatmentNote>,
    @InjectRepository(Patient) private patients: Repository<Patient>,
    @InjectRepository(Appointment) private appts: Repository<Appointment>,
    @InjectRepository(User) private users: Repository<User>,
  ) {}

  async listForPatient(patientId: number) {
    const patient = await this.patients.findOne({ where: { id: patientId } });
    if (!patient) throw new NotFoundException('No matching patient record was found');

    const rows = await this.notes
      .createQueryBuilder('n')
      .where('n.patientId = :patientId', { patientId })
      .orderBy('n.createdAt', 'DESC')
      .addOrderBy('n.id', 'DESC')
      .getMany(); // REQ-29 reverse chronological

    if (!rows.length) return [];
    const dIds = [...new Set(rows.map((n) => n.dentistId))];
    const dentists = await this.users.find({ where: { id: In(dIds) } });
    const dm = new Map(dentists.map((u) => [u.id, `Dr. ${u.firstName} ${u.lastName}`]));
    return rows.map((n) => ({ ...n, dentistName: dm.get(n.dentistId) || 'Dentist' }));
  }

  async add(patientId: number, dentistId: number, d: Partial<TreatmentNote>) {
    const patient = await this.patients.findOne({ where: { id: patientId } });
    if (!patient) throw new NotFoundException('No matching patient record was found'); // TC-024

    const errors: string[] = [];
    if (!String(d.diagnosis || '').trim()) errors.push('diagnosis is required');
    if (!String(d.procedure || '').trim()) errors.push('procedure is required');
    if (errors.length) throw new BadRequestException(errors); // TC-025

    const saved = await this.notes.save(
      this.notes.create({
        patientId,
        dentistId,
        appointmentId: d.appointmentId ?? null,
        diagnosis: String(d.diagnosis).trim(),
        procedure: String(d.procedure).trim(),
        materials: d.materials ? String(d.materials).trim() : null,
        nextSteps: d.nextSteps ? String(d.nextSteps).trim() : null,
      }),
    );

    if (d.appointmentId) {
      await this.appts.update({ id: d.appointmentId, patientId }, { treatmentNoteId: saved.id });
    }

    const dentist = await this.users.findOne({ where: { id: dentistId } });
    return {
      ...saved,
      dentistName: dentist ? `Dr. ${dentist.firstName} ${dentist.lastName}` : 'Dentist',
    };
  }

  async update(patientId: number, noteId: number, dentistId: number, d: Partial<TreatmentNote>) {
    const existing = await this.notes.findOne({ where: { id: noteId, patientId } });
    if (!existing) throw new NotFoundException('Treatment note not found');

    const nextDiagnosis = 'diagnosis' in d ? String(d.diagnosis || '').trim() : existing.diagnosis;
    const nextProcedure = 'procedure' in d ? String(d.procedure || '').trim() : existing.procedure;
    const errors: string[] = [];
    if (!nextDiagnosis) errors.push('diagnosis is required');
    if (!nextProcedure) errors.push('procedure is required');
    if (errors.length) throw new BadRequestException(errors);

    existing.diagnosis = nextDiagnosis;
    existing.procedure = nextProcedure;
    if ('materials' in d) existing.materials = d.materials ? String(d.materials).trim() : null;
    if ('nextSteps' in d) existing.nextSteps = d.nextSteps ? String(d.nextSteps).trim() : null;
    existing.dentistId = dentistId;

    const saved = await this.notes.save(existing);
    const dentist = await this.users.findOne({ where: { id: dentistId } });
    return {
      ...saved,
      dentistName: dentist ? `Dr. ${dentist.firstName} ${dentist.lastName}` : 'Dentist',
    };
  }
}
