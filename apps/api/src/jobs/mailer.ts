import { Inject, Injectable, Logger } from "@nestjs/common";
import { Database, ENV } from "../core/database";
import type { Env } from "../env";
import type { UserTokenPurpose } from "../generated/prisma/client";
import { hashToken, newToken } from "../auth/secrets";
import { Schools } from "../school/schools";
import { EmailRefused, viaResend, viaSmtp2go, type Message } from "./email-providers";
import type { EmailJob, NotificationJob } from "./jobs";

const HOUR = 3_600_000;
const LINKS: Record<UserTokenPurpose, { path: string; ms: number }> = {
  VERIFY_EMAIL: { path: "/verify-email", ms: 48 * HOUR },
  RESET_PASSWORD: { path: "/reset-password", ms: HOUR },
  INVITE: { path: "/reset-password", ms: 7 * 24 * HOUR },
};

const TEXT = {
  VERIFY_EMAIL: (school: string, link: string) => ({
    subject: `Confirm your email for ${school}`,
    text: `Welcome to ${school}.\n\nConfirm your email:\n${link}\n\nThe link works for 48 hours. If you did not register, ignore this email.`,
  }),
  RESET_PASSWORD: (school: string, link: string) => ({
    subject: `Reset your ${school} password`,
    text: `Choose a new password:\n${link}\n\nThe link works once, for 1 hour. If you did not ask for this, ignore this email.`,
  }),
  INVITE: (school: string, link: string) => ({
    subject: `Your ${school} account`,
    text: `An account was created for you at ${school}.\n\nChoose your password:\n${link}\n\nThe link works for 7 days.`,
  }),
  ALREADY_REGISTERED: (school: string) => ({
    subject: `You already have an account at ${school}`,
    text: `Someone tried to register with this email, but you already have an account at ${school}. Log in, or use "Forgot password". If it was not you, ignore this email.`,
  }),
};

@Injectable()
export class Mailer {
  /** Development and tests only. */
  readonly sent: Message[] = [];
  private readonly log = new Logger("Email");

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(Database) private readonly db: Database,
    @Inject(Schools) private readonly schools: Schools,
  ) {}

  async handle({ schoolId, userId, template }: EmailJob): Promise<void> {
    // The link is made here and only its hash is saved, so no working link sits in the job table.
    const message = await this.db.inSchool(schoolId, async (tx) => {
      const user = await tx.user.findFirst({
        where: { schoolId, id: userId, status: "ACTIVE" },
        select: { email: true, school: { select: { name: true, subdomain: true, ownDomain: true } } },
      });
      if (!user) return null;
      if (template === "ALREADY_REGISTERED") return { to: user.email, ...TEXT.ALREADY_REGISTERED(user.school.name) };
      const token = newToken(schoolId);
      const { path, ms } = LINKS[template];
      await tx.userToken.create({
        data: { schoolId, userId, purpose: template, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + ms) },
      });
      // After "#" the token never reaches a server log.
      const link = `${this.schools.portalUrl(user.school, path)}#token=${token}`;
      return { to: user.email, ...TEXT[template](user.school.name, link) };
    });
    if (message) await this.deliver(message);
  }

  /** The email copy, because people turn push messages off. The phone copy is in push.ts. */
  async notify({ schoolId, notificationId }: NotificationJob): Promise<void> {
    const n = await this.db.inSchool(schoolId, (tx) => tx.notification.findFirst({
      where: { schoolId, id: notificationId, sentAt: null, OR: [{ user: { status: "ACTIVE" } }, { type: "SERVICE", user: { status: "LOCKED", role: "OWNER" } }] }, include: { school: { select: { name: true } }, user: { select: { email: true } } } }));
    if (!n) return;
    await this.deliver({ to: n.user.email, subject: n.title, text: `${n.body}\n\n${n.school.name}` }, n.id);
    await this.db.inSchool(schoolId, (tx) => tx.notification.updateMany({ where: { schoolId, id: n.id }, data: { sentAt: new Date() } }));
  }

  async deliver(message: Message, onceKey?: string): Promise<void> {
    if (this.env.EMAIL_TRANSPORT === "console") {
      this.sent.push(message);
      if (this.env.NODE_ENV === "development") {
        this.log.log(`To: ${message.to}\nSubject: ${message.subject}\n\n${message.text}`);
      }
      return;
    }
    try {
      return await viaResend(this.env, message, onceKey);
    } catch (e) {
      // After no answer the first email may still arrive. Two are better than none.
      if (!(e instanceof EmailRefused) || !this.env.SMTP2GO_API_KEY) throw e;
      this.log.warn(`${e.message}. Using the backup`);
      await viaSmtp2go(this.env, message);
      await this.tellBackupUsed(e.message);
    }
  }

  /** Once a day: the backup hides the problem, and it has limits of its own. */
  private async tellBackupUsed(reason: string): Promise<void> {
    try {
      const mark = { provider: "alert", eventId: `email-backup:${new Date().toISOString().slice(0, 10)}` };
      if (!(await this.db.withoutSchool.webhookEvent.createMany({ data: mark, skipDuplicates: true })).count) return;
      const admins = await this.db.platform.platformAdmin.findMany({ where: { status: "ACTIVE" }, select: { email: true } });
      for (const { email } of admins) await viaSmtp2go(this.env, { to: email, subject: "Emails are using the backup provider", text: `${reason}.\n\nEmails still go out through SMTP2GO, but only up to its limits. Check the Resend account: its free plan stops at 100 emails a day.` });
    } catch (e) { // the email itself was sent, so this must not send it again
      this.log.warn(`Could not tell the admins about the backup: ${e instanceof Error ? e.name : "error"}`);
    }
  }
}
