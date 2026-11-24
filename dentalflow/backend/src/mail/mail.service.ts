import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as nodemailer from 'nodemailer';
import { Repository } from 'typeorm';
import { MailKind, MailLog, MailStatus } from '../entities';
import { CLINIC_NAME } from './mail.templates';


export interface MailInput {
  kind: MailKind;
  to?: string | null;
  subject: string;
  text: string;
  appointmentId?: number | null;
  patientId?: number | null;
}

/**
 * Sends email through any SMTP server (REQ-03, REQ-10 to REQ-13) and writes every attempt to mail_log.
 * Without SMTP_HOST the message is printed to the API console instead (status "logged"), so the app
 * runs locally with zero setup. A mail failure never breaks booking: it is logged and the caller carries on.
 */
@Injectable()
export class MailService {
  private log = new Logger('Mail');
  private transport: nodemailer.Transporter | null = null;

  constructor(@InjectRepository(MailLog) private logs: Repository<MailLog>) {}

  get configured() { return !!process.env.SMTP_HOST; }

  private getTransport() {
    if (!this.transport) {
      const port = Number(process.env.SMTP_PORT) || 587;
      this.transport = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
        connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 10000,
      });
    }
    return this.transport;
  }

  /** Checks the SMTP login without sending anything (used by the secretary's "Test email" check). */
  async status() {
    if (!this.configured) return { configured: false, ok: false, message: 'SMTP_HOST is not set: emails are printed in the API console only.' };
    try { await this.getTransport().verify(); return { configured: true, ok: true, host: process.env.SMTP_HOST, message: 'Connected to the SMTP server.' }; }
    catch (e: any) { return { configured: true, ok: false, host: process.env.SMTP_HOST, message: String(e?.message || e).slice(0, 300) }; }
  }

  async send(m: MailInput): Promise<MailStatus> {
    let status: MailStatus;
    let error: string | null = null;
    if (!m.to) {
      status = 'no_contact'; // patient has no email: surfaces in the secretary's follow-up list
    } else if (!this.configured) {
      status = 'logged';
      this.log.log(`[no SMTP configured] To: ${m.to} | ${m.subject}\n${m.text}`);
    } else {
      try {
        await this.getTransport().sendMail({
          from: process.env.MAIL_FROM || process.env.SMTP_FROM || `${CLINIC_NAME} <${process.env.SMTP_USER || 'no-reply@localhost'}>`,
          to: m.to, subject: m.subject, text: m.text,
        });
        status = 'sent';
      } catch (e: any) {
        status = 'failed';
        error = String(e?.message || e).slice(0, 500);
        this.log.warn(`Email to ${m.to} failed: ${error}`);
      }
    }
    try {
      await this.logs.save(this.logs.create({
        kind: m.kind, appointmentId: m.appointmentId ?? null, patientId: m.patientId ?? null,
        toEmail: m.to || null, subject: m.subject, status, error,
      }));
    } catch (e: any) { this.log.warn(`Could not write mail log: ${e?.message}`); }
    return status;
  }
}
