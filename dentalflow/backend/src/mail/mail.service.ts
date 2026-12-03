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

  async sendOtpEmail(
    to: string,
    code: string,
    purpose: 'registration' | 'change_password' | 'reset_password',
  ) {
    const purposeDetails = {
      registration: {
        subject: 'Verify Your DentaFlow Account',
        heading: 'Email Verification',
        message: 'Use this code to verify your DentaFlow account.',
      },
      change_password: {
        subject: 'DentaFlow Password Change Verification',
        heading: 'Password Change Request',
        message: 'Use this code to authorize your password change.',
      },
      reset_password: {
        subject: 'DentaFlow Password Reset',
        heading: 'Password Reset Request',
        message: 'Use this code to reset your DentaFlow password.',
      },
    };

    const details = purposeDetails[purpose];
    let status: MailStatus;
    let error: string | null = null;

    if (!this.configured) {
      status = 'logged';
      this.log.log(`[no SMTP configured] OTP (${purpose}) To: ${to} | Code: ${code}`);
    } else {
      try {
        await this.getTransport().sendMail({
          from:
            process.env.MAIL_FROM ||
            process.env.SMTP_FROM ||
            `${CLINIC_NAME} <${process.env.SMTP_USER || 'no-reply@localhost'}>`,
          to,
          subject: details.subject,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 500px; margin: auto; padding: 24px; color: #0A2558;">
              <h2>${details.heading}</h2>
              <p>Hello,</p>
              <p>${details.message}</p>
              <div style="background: #F4F8FA; border: 1px solid #E2EEF2; padding: 20px; text-align: center; border-radius: 12px; margin: 24px 0;">
                <h1 style="letter-spacing: 8px; margin: 0; color: #0E7C86;">${code}</h1>
              </div>
              <p>This code expires in <strong>5 minutes</strong>.</p>
              <p>If you did not request this code, you can safely ignore this email.</p>
              <hr />
              <p style="font-size: 12px; color: #64748b;">
                DentaFlow Automated Email. Please do not reply.
              </p>
            </div>
          `,
        });
        status = 'sent';
      } catch (e: any) {
        status = 'failed';
        error = String(e?.message || e).slice(0, 500);
        this.log.warn(`OTP email to ${to} failed: ${error}`);
      }
    }

    try {
      await this.logs.save(
        this.logs.create({
          kind: 'otp',
          appointmentId: null,
          patientId: null,
          toEmail: to,
          subject: details.subject,
          status,
          error,
        }),
      );
    } catch (e: any) {
      this.log.warn(`Could not write mail log: ${e?.message}`);
    }

    return status;
  }
}
