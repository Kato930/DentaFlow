import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog } from '../entities';

export interface AuditEntry {
  action: string;
  userId?: number | null;
  patientId?: number | null;
  targetTable?: string | null;
  targetId?: number | null;
  ipAddress?: string | null;
  detail?: string | null;
}

/**
 * RA 10173 (Data Privacy Act) audit logger.
 * Records actor user_id, action, target_table, target_id, ip_address, and created_at.
 * Failures to write audit rows are logged as warnings and never break core clinical flows.
 */
@Injectable()
export class AuditLogService {
  private logger = new Logger('AuditLog');

  constructor(@InjectRepository(AuditLog) private repo: Repository<AuditLog>) {}

  static extractIp(req: any): string | null {
    const fwd = req?.headers?.['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd.trim()) {
      return fwd.split(',')[0].trim().slice(0, 64);
    }
    const raw = req?.ip || req?.socket?.remoteAddress || null;
    return raw ? String(raw).slice(0, 64) : null;
  }

  async log(entry: AuditEntry): Promise<void> {
    try {
      await this.repo.save(
        this.repo.create({
          action: entry.action,
          actorUserId: entry.userId ?? null,
          patientId: entry.patientId ?? null,
          targetTable: entry.targetTable ?? null,
          targetId: entry.targetId ?? null,
          ipAddress: entry.ipAddress ?? null,
          detail: entry.detail ?? null,
        }),
      );
    } catch (e: any) {
      this.logger.warn(`Audit log write failed (${entry.action}): ${e?.message}`);
    }
  }

  recent(limit = 100) {
    return this.repo.find({
      order: { createdAt: 'DESC', id: 'DESC' },
      take: Math.min(Math.max(limit, 1), 500),
    });
  }
}
