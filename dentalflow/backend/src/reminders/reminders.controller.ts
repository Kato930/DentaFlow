import {
  Controller,
  Get,
  Headers,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Public, Roles } from '../common';
import { RemindersService } from './reminders.service';

@Controller()
export class RemindersController {
  constructor(private svc: RemindersService) {}

  /** Vercel Cron endpoint (SPEC.md): GET /api/cron/reminders secured by Bearer CRON_SECRET. */
  @Public()
  @Get('cron/reminders')
  async vercelCronGet(@Headers('authorization') auth?: string) {
    return this.cron(auth);
  }

  @Public()
  @Post('cron/reminders')
  async vercelCronPost(@Headers('authorization') auth?: string) {
    return this.cron(auth);
  }

  /** Backward-compatible scheduler alias. */
  @Public()
  @Get('jobs/reminders')
  async cronGet(@Headers('authorization') auth?: string) {
    return this.cron(auth);
  }

  @Public()
  @Post('jobs/reminders')
  async cronPost(@Headers('authorization') auth?: string) {
    return this.cron(auth);
  }

  private async cron(auth?: string) {
    const secret = process.env.CRON_SECRET;
    if (!secret) throw new ServiceUnavailableException('CRON_SECRET is not set on the server.');
    if (auth !== `Bearer ${secret}`) throw new UnauthorizedException('Invalid cron secret.');
    return this.svc.runDue();
  }

  /** Secretary button: "Send due reminders now". */
  @Roles('secretary', 'dentist')
  @Post('reminders/run')
  run() {
    return this.svc.runDue();
  }

  @Roles('secretary', 'dentist')
  @Get('reminders/log')
  log() {
    return this.svc.recentLog();
  }

  @Roles('secretary', 'dentist')
  @Get('reminders/delivery-log')
  deliveryLog() {
    return this.svc.recentReminderLog();
  }
}
