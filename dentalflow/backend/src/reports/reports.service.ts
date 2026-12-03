import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser, todayStr } from '../common';
import { Appointment, Branch } from '../entities';
import { startMs } from '../risk/risk.service';

@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(Appointment) private appts: Repository<Appointment>,
    @InjectRepository(Branch) private branches: Repository<Branch>,
  ) {}

  async clinicReport(actor: AuthUser, q: { from?: string; to?: string; branchId?: string }) {
    const qb = this.appts.createQueryBuilder('a');
    if (q.from) qb.andWhere('a.date >= :from', { from: q.from });
    if (q.to) qb.andWhere('a.date <= :to', { to: q.to });

    const scopedBranchId =
      actor.role === 'secretary' && actor.branchId
        ? actor.branchId
        : q.branchId
          ? Number(q.branchId)
          : undefined;
    if (scopedBranchId) {
      qb.andWhere('a.branchId = :branchId', { branchId: scopedBranchId });
    }

    const [rows, allBranches] = await Promise.all([
      qb.getMany(),
      this.branches.find({ order: { id: 'ASC' } }),
    ]);

    const today = todayStr();
    const isLateCancel = (a: Appointment) =>
      a.status === 'cancelled' &&
      !!a.cancelledAt &&
      Date.parse(a.cancelledAt) > startMs(a.date, a.startTime) - 24 * 3600_000;

    const completedCount = rows.filter((a) => a.status === 'completed').length;
    const noShowCount = rows.filter((a) => a.status === 'no_show').length;
    const cancelledCount = rows.filter((a) => a.status === 'cancelled').length;
    const lateCancellationCount = rows.filter(isLateCancel).length;
    const upcomingRows = rows.filter(
      (a) => ['scheduled', 'booked', 'confirmed'].includes(a.status) && a.date >= today,
    );
    const upcomingCount = upcomingRows.length;
    const highRiskUpcomingCount = upcomingRows.filter((a) => a.riskLevel === 'high').length;

    const finished = completedCount + noShowCount;
    const attendanceRate = finished > 0 ? Math.round((completedCount / finished) * 1000) / 10 : 100;
    const noShowRate = finished > 0 ? Math.round((noShowCount / finished) * 1000) / 10 : 0;

    const targetBranches = scopedBranchId
      ? allBranches.filter((b) => b.id === scopedBranchId)
      : allBranches;

    const byBranch = targetBranches.map((b) => {
      const bRows = rows.filter((a) => a.branchId === b.id);
      const bCompleted = bRows.filter((a) => a.status === 'completed').length;
      const bNoShows = bRows.filter((a) => a.status === 'no_show').length;
      const bCancelled = bRows.filter((a) => a.status === 'cancelled').length;
      const bFinished = bCompleted + bNoShows;
      return {
        branchId: b.id,
        branchName: b.name,
        total: bRows.length,
        completed: bCompleted,
        noShows: bNoShows,
        cancelled: bCancelled,
        attendanceRate: bFinished > 0 ? Math.round((bCompleted / bFinished) * 1000) / 10 : 100,
      };
    });

    return {
      clinic: process.env.CLINIC_NAME || 'DentaFlow Dental Clinic',
      from: q.from || null,
      to: q.to || null,
      branchId: scopedBranchId ?? null,
      generatedAt: new Date(Date.now() + 8 * 3600_000).toISOString().replace('Z', '+08:00'),
      totalAppointments: rows.length,
      completedCount,
      noShowCount,
      cancelledCount,
      lateCancellationCount,
      upcomingCount,
      highRiskUpcomingCount,
      attendanceRate,
      noShowRate,
      byBranch,
    };
  }
}
