import nodemailer from "nodemailer";
import { env } from "../config/env";
import { logger } from "./logger";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

const transport = env.SMTP_HOST
  ? nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
    })
  : null;

/** Messages "sent" during tests, so tests can read the reset links. */
export const outbox: Mail[] = [];

/**
 * Sends an email. With no SMTP server configured (local development) the message is written to the log instead,
 * which is how you read a password-reset link without setting up email.
 */
export async function sendMail(mail: Mail): Promise<void> {
  if (env.NODE_ENV === "test") {
    outbox.push(mail);
    return;
  }
  if (!transport) {
    logger.info({ to: mail.to, subject: mail.subject }, `EMAIL (not sent, no SMTP configured)\n${mail.text}`);
    return;
  }
  try {
    await transport.sendMail({ from: env.MAIL_FROM, ...mail });
  } catch (err) {
    // A failed email must never break the request that triggered it.
    logger.error({ err, to: mail.to }, "Failed to send email");
  }
}
