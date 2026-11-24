import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Appointment } from '../entities';

export type RiskLevel = 'low' | 'medium' | 'high';
export interface Risk { score: number; level: RiskLevel; noShows: number; lateCancels: number; finished: number }

/** Prior: a patient with no history starts at 1 no-show in 4 visits = 25, "low" (REQ-14 neutral score). */
const PRIOR_NO_SHOWS = 1;
const PRIOR_VISITS = 4;
export const HIGH_AT = 50;
export const MEDIUM_AT = 30;

export function riskFrom(noShows: number, lateCancels: number, finished: number): Risk {
  const score = Math.round(((noShows + 0.5 * lateCancels + PRIOR_NO_SHOWS) / (finished + lateCancels + PRIOR_VISITS)) * 100);
  const level: RiskLevel = score >= HIGH_AT ? 'high' : score >= MEDIUM_AT ? 'medium' : 'low';
  return { score, level, noShows, lateCancels, finished };
}

export function startMs(date: string, time: string) { return Date.parse(`${date}T${time}:00+08:00`); }

/**
 * No-show risk from the patient's own appointment history (REQ-08).
 * Counts completed visits, no-shows, and late cancellations (cancelled less than 24 hours before the visit).
 * Smoothed with a prior so one missed visit does not brand a patient as high risk.
 */
@Injectable()
export class RiskService {
  constructor(@InjectRepository(Appointment) private appts: Repository<Appointment>) {}

  async forPatient(patientId: number, excludeApptId?: number): Promise<Risk> {
    const past = await this.appts.find({ where: { patientId, status: In(['completed', 'no_show', 'cancelled']) } });
    let noShows = 0, completed = 0, late = 0;
    for (const a of past) {
      if (a.id === excludeApptId) continue;
      if (a.status === 'no_show') noShows++;
      else if (a.status === 'completed') completed++;
      else if (a.cancelledAt && Date.parse(a.cancelledAt) > startMs(a.date, a.startTime) - 24 * 3600_000) late++;
    }
    return riskFrom(noShows, late, completed + noShows);
  }

  /** Recomputes and stores the score on one appointment. */
  async refresh(a: Appointment): Promise<Risk> {
    const r = await this.forPatient(a.patientId, a.id);
    if (a.riskScore !== r.score || a.riskLevel !== r.level) {
      a.riskScore = r.score; a.riskLevel = r.level;
      await this.appts.update(a.id, { riskScore: r.score, riskLevel: r.level });
    }
    return r;
  }
}
