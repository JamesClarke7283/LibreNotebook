// Tiny SMTP helper. Builds a nodemailer transport from $SMTP_* env vars
// and exposes a single `sendEmail({to, subject, text, html?})`. Returns
// `false` (does not throw) when no SMTP host is configured — callers
// then know to skip / log instead of failing the request.

import nodemailer, { type Transporter } from "nodemailer";
import { envSmtpConfig } from "./env-config.ts";
import { errorMessage, getLogger } from "./logger.ts";

const log = getLogger("email");
let transport: Transporter | null = null;

export function emailEnabled(): boolean {
  return envSmtpConfig() !== null;
}

function getTransport(): Transporter | null {
  const smtp = envSmtpConfig();
  if (!smtp) return null;
  transport ??= nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtp.user ? { user: smtp.user, pass: smtp.pass ?? "" } : undefined,
  });
  return transport;
}

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export async function sendEmail(msg: MailMessage): Promise<boolean> {
  const t = getTransport();
  if (!t) {
    log.warn("SMTP not configured — would have sent", {
      to: msg.to,
      subject: msg.subject,
    });
    return false;
  }
  const smtp = envSmtpConfig()!;
  try {
    await t.sendMail({
      from: smtp.from,
      to: msg.to,
      subject: msg.subject,
      text: msg.text,
      html: msg.html,
    });
    log.info("email sent", { to: msg.to, subject: msg.subject });
    return true;
  } catch (err) {
    log.warn("email send failed", {
      to: msg.to,
      error: errorMessage(err),
    });
    return false;
  }
}
