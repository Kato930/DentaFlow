
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

@Injectable()
export class MailService {
  private transporter: Transporter;

  constructor(private config: ConfigService) {
    this.transporter = nodemailer.createTransport({
      host: this.config.get<string>('SMTP_HOST'),
      port: Number(this.config.get('SMTP_PORT')),
      secure: this.config.get('SMTP_SECURE') === 'true',
      auth: {
        user: this.config.get<string>('SMTP_USER'),
        pass: this.config.get<string>('SMTP_PASS'),
      },
    });
  }

  async verifyConnection() {
    return this.transporter.verify();
  }

  async sendTestEmail(to: string) {
    return this.transporter.sendMail({
      from: this.config.get<string>('SMTP_FROM'),
      to,
      subject: 'NestJS Gmail SMTP Test',
      html: `
        <h2>SMTP Setup Successful!</h2>
        <p>Your NestJS application can now send emails.</p>
      `,
    });
  }
}
