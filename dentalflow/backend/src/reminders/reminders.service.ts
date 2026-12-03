import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { todayStr } from '../common';
import { DeletionService } from '../deletion/deletion.service';
import { Appointment, MailLog, Patient, ReminderLog } from '../entities';
import { RiskService, startMs } from '../risk/risk.service';
import { NotifyService } from './notify.service';

export interface RunSummary { checked: number; sent: number; logged: number; failed: number; noContact: number; deletions: number }

@Injectable()
export class RemindersService implements OnApplicationBootstrap {
  private log = new Logger('Reminders');
  private running = false;

  constructor(
    @InjectRepository(Appointment) private appts: Repository<Appointment>,
    @InjectRepository(MailLog) private logs: Repository<MailLog>,
    @InjectRepository(ReminderLog) private reminderLogs: Repository<ReminderLog>,
    @InjectRepository(Patient) private patients: Repository<Patient>,
    private notify: NotifyService,
    private risk: RiskService,
    private deletion: DeletionService,
  ) {}

  /** Local / always-on hosting: check every REMINDER_INTERVAL_MIN minutes (0 turns it off). On Vercel use the cron. */
  onApplicationBootstrap() {
    const min = Number(process.env.REMINDER_INTERVAL_MIN ?? 15);
    if (process.env.VERCEL || !min) return;
    setTimeout(() => this.runDue().catch(() => undefined), 20_000).unref();
    setInterval(() => this.runDue().catch((e) => this.log.warn(String(e?.message))), min * 60_000).unref();
  }

  /**
   * Sends every reminder that is due. Safe to call as often as you like: each reminder goes out once.
   *  - 24 hours before every active appointment (REQ-10)
   *  - an extra 48-hour reminder for high-risk appointments (REQ-11)
   *  - new patients with no history are scored neutral and get the standard reminder only (REQ-14)
   * A failed send is retried on the next run.
   */
  async runDue(now = Date.now()): Promise<RunSummary> {
    const sum: RunSummary = { checked: 0, sent: 0, logged: 0, failed: 0, noContact: 0, deletions: 0 };
    if (this.running) return sum;
    this.running = true;
    try {
      const today = todayStr();
      const upto = new Date(now + 8 * 3600_000 + 3 * 86400_000).toISOString().slice(0, 10);
      // Skip already-confirmed appointments so confirmed visits never receive duplicate reminders (SPEC.md F2)
      const list = await this.appts.createQueryBuilder('a')
        .where("a.status IN ('scheduled','booked')").andWhere('a.date >= :today', { today }).andWhere('a.date <= :upto', { upto })
        .orderBy('a.date', 'ASC').addOrderBy('a.startTime', 'ASC').getMany();
      for (const a of list) {
        const hours = (startMs(a.date, a.startTime) - now) / 3600_000;
        if (hours <= 0) continue;
        sum.checked++;
        await this.risk.refresh(a);
        // REMINDER_SLACK_HOURS: with only one run a day (Vercel Hobby) set 8 so tomorrow's visits are reminded this morning
        const slack = Number(process.env.REMINDER_SLACK_HOURS) || 0;
        const due24 = hours <= 24 + slack && !a.reminder24SentAt;
        const due48 = a.riskLevel === 'high' && hours <= 48 + slack && !a.reminder48SentAt;
        if (due24) {
          // when both are due at once (booked late), the 24-hour reminder covers it: no double email
          if (await this.deliver(a, 24, sum)) {
            const stamp = new Date(now).toISOString();
            await this.appts.update(a.id, { reminder24SentAt: stamp, ...(due48 ? { reminder48SentAt: stamp } : {}) });
          }
        } else if (due48) {
          if (await this.deliver(a, 48, sum)) await this.appts.update(a.id, { reminder48SentAt: new Date(now).toISOString() });
        }
      }
      sum.deletions = await this.deletion.runDue(now); // finished account-deletion holds (UC-10)
      return sum;
    } finally { this.running = false; }
  }

  /** true = done (do not retry); false = failed, try again next run. */
  private async deliver(a: Appointment, hours: 24 | 48, sum: RunSummary) {
    const s = await this.notify.reminder(a, hours);
    if (s === 'sent') sum.sent++;
    else if (s === 'logged') sum.logged++;
    else if (s === 'no_contact') sum.noContact++;
    else { sum.failed++; return false; }
    return true;
  }

  /** The reminder log (REQ-13), newest first, with patient names. */
  async recentLog(limit = 50) {
    const rows = await this.logs.find({ order: { id: 'DESC' }, take: limit });
    const ids = [...new Set(rows.map((r) => r.patientId).filter((x): x is number => !!x))];
    const ps = ids.length ? await this.patients.find({ where: { id: In(ids) } }) : [];
    const names = new Map(ps.map((p) => [p.id, `${p.firstName} ${p.lastName}`]));
    return rows.map((r) => ({ ...r, patientName: r.patientId ? names.get(r.patientId) || '' : '' }));
  }

  recentReminderLog(limit = 50) {
    return this.reminderLogs.find({ order: { id: 'DESC' }, take: limit });
  }
}
