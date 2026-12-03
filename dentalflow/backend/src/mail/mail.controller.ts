import { BadRequestException, Body, Controller, Get, Post } from '@nestjs/common';
import { Roles } from '../common';
import { MailService } from './mail.service';

/** Secretary-only SMTP checks (replaces the open /smtp-test page: nobody can send mail without logging in). */
@Controller('mail')
export class MailController {
  constructor(private mail: MailService) {}

  @Roles('secretary') @Get('status')
  status() { return this.mail.status(); }

  @Roles('secretary') @Post('test')
  async test(@Body() body: { to?: string }) {
    const to = (body?.to || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) throw new BadRequestException('Enter a valid email address.');
    const status = await this.mail.send({
      kind: 'test', to, subject: 'DentaFlow test email',
      text: 'SMTP is working. Your DentaFlow app can send emails (confirmations and reminders).',
    });
    return { status };
  }
}
