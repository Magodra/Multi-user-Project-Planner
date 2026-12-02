/**
 * Outgoing email (invitations and set-password links). SMTP through
 * nodemailer when `mail` is configured; otherwise messages go to the server
 * log, so a development setup works without a mail server.
 */
import { createTransport } from "nodemailer";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  /** False when messages are only logged (no mail server configured). */
  readonly configured: boolean;
  send(message: MailMessage): Promise<void>;
}

export interface MailConfig {
  /** SMTP URL, e.g. smtps://user:pass@smtp.example.com:465 or smtp://smtp.example.com:587 (STARTTLS). */
  smtp: string;
  /** Sender, e.g. "Project Planner <planner@example.com>". */
  from: string;
}

export class SmtpMailer implements Mailer {
  readonly configured = true;
  private readonly transport;

  constructor(private readonly config: MailConfig) {
    this.transport = createTransport(config.smtp);
  }

  async send(message: MailMessage): Promise<void> {
    await this.transport.sendMail({ from: this.config.from, ...message });
  }
}

/** No mail server: the message (with its link) is written to the server log. */
export class LogMailer implements Mailer {
  readonly configured = false;

  constructor(private readonly log: (line: string) => void = console.log) {}

  send(message: MailMessage): Promise<void> {
    this.log(
      `[mail not configured] To: ${message.to}\nSubject: ${message.subject}\n\n${message.text}\n`,
    );
    return Promise.resolve();
  }
}

/** Keeps sent messages in memory (tests). */
export class MemoryMailer implements Mailer {
  readonly configured = true;
  readonly sent: MailMessage[] = [];
  /** Set to make the next sends fail. */
  failWith: Error | null = null;

  send(message: MailMessage): Promise<void> {
    if (this.failWith) return Promise.reject(this.failWith);
    this.sent.push(message);
    return Promise.resolve();
  }
}

export function createMailer(config: MailConfig | undefined): Mailer {
  return config ? new SmtpMailer(config) : new LogMailer();
}
