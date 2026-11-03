import { Injectable, Logger } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { env } from '../config';

export type Mail = { to: string; subject: string; text: string; html: string };

@Injectable()
export class MailService {
  private readonly log = new Logger(MailService.name);
  private readonly transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  });

  async send(mail: Mail): Promise<void> {
    await this.transport.sendMail({ from: env.MAIL_FROM, ...mail });
    this.log.log(`sent "${mail.subject}"`);
  }

  /** For auth emails: a failed send must not fail the request (user can resend). */
  async sendQuietly(mail: Mail): Promise<void> {
    try {
      await this.send(mail);
    } catch (err) {
      this.log.error(`failed to send "${mail.subject}": ${(err as Error).message}`);
    }
  }
}
