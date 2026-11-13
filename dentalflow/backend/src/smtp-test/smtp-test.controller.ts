
import { Controller, Get } from '@nestjs/common';
import { MailService } from '../mail/mail.service';
import { Public } from '../common';

@Public()
@Controller('smtp-test')
export class SmtpTestController {
  constructor(private readonly mailService: MailService) {}

  // Test Gmail SMTP connection
  @Get()
  async test() {
    return await this.mailService.verifyConnection();
  }

  // Send a test email
  @Get('send-test')
  async sendTest() {
    return await this.mailService.sendTestEmail(
      'asuraknight101@gmail.com',

    );
  }
}
