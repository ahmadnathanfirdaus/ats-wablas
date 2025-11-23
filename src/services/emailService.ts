import nodemailer from 'nodemailer';
import { logger } from '../utils/logger.js';
import { getRuntimeConfig } from './runtimeConfigService.js';

export async function sendAnalysisEmail(subject: string, html: string) {
  const cfg = getRuntimeConfig();
  const transporter = nodemailer.createTransport({
    host: cfg.smtp.host,
    port: cfg.smtp.port,
    secure: cfg.smtp.port === 465,
    auth: {
      user: cfg.smtp.user,
      pass: cfg.smtp.pass,
    },
  });

  const recipients = cfg.notify.emailList.length ? cfg.notify.emailList : cfg.smtp.to;

  try {
    const info = await transporter.sendMail({
      from: cfg.smtp.from,
      to: recipients,
      subject,
      html,
    });
    logger.info({ messageId: info.messageId }, 'Email sent');
  } catch (err: any) {
    logger.error({ err: err.message }, 'Failed to send email');
  }
}

export async function sendTestEmail(to: string[], subject: string, html: string) {
  const cfg = getRuntimeConfig();
  const transporter = nodemailer.createTransport({
    host: cfg.smtp.host,
    port: cfg.smtp.port,
    secure: cfg.smtp.port === 465,
    auth: {
      user: cfg.smtp.user,
      pass: cfg.smtp.pass,
    },
  });
  try {
    const info = await transporter.sendMail({
      from: cfg.smtp.from,
      to,
      subject,
      html,
    });
    logger.info({ messageId: info.messageId, to }, 'Test email sent');
    return info;
  } catch (err: any) {
    logger.error({ err: err.message }, 'Failed to send test email');
    throw err;
  }
}
