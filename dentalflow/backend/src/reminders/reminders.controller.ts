import {
  Controller, Get, Headers, Post, ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import { Public, Roles } from '../common';
import { RemindersService } from './reminders.service';

@Controller()
export class RemindersController {
  constructor(private svc: RemindersService) {}

  /** Called by the scheduler (Vercel Cron or any pinger) with `Authorization: Bearer <CRON_SECRET>`. */
  @Public() @Get('jobs/reminders')
  async cronGet(@Headers('authorization') auth?: string) { return this.cron(auth); }

  @Public() @Post('jobs/reminders')
  async cronPost(@Headers('authorization') auth?: string) { return this.cron(auth); }

  private async cron(auth?: string) {
    const secret = process.env.CRON_SECRET;
    if (!secret) throw new ServiceUnavailableException('CRON_SECRET is not set on the server.');
    if (auth !== `Bearer ${secret}`) throw new UnauthorizedException('Invalid cron secret.');
    return this.svc.runDue();
  }

  /** Secretary button: "Send due reminders now". */
  @Roles('secretary') @Post('reminders/run')
  run() { return this.svc.runDue(); }

  @Roles('secretary') @Get('reminders/log')
  log() { return this.svc.recentLog(); }
}
