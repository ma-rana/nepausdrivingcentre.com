// Slow or outside work is saved as a job in the SAME transaction as the change that caused it, so a
// restart cannot lose it. A job holds IDs only: the job table is not a place for secrets or names.
import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { fromPrisma, PgBoss } from "pg-boss";
import { ENV, type Tx } from "../core/database";
import type { Env } from "../env";

export interface EmailJob {
  schoolId: string;
  userId: string;
  template: "VERIFY_EMAIL" | "RESET_PASSWORD" | "INVITE" | "ALREADY_REGISTERED";
}

export interface NotificationJob {
  schoolId: string;
  notificationId: string;
}

export interface ReminderJob { schoolId: string; bookingId: string; kind: "FIRST" | "LAST" | "QUIZ" }
export interface RefundJob { schoolId: string; refundId: string }
/** Expo's receipt number, and the phone it was for. */
export interface ReceiptJob { schoolId: string; tickets: { ticket: string; phoneId: string }[] }

/** Created by scripts/prepare-jobs.ts with the owner's login. The app's login cannot change tables. */
export const QUEUES = {
  email: { retryLimit: 5, retryDelay: 30, retryBackoff: true },
  notification: { retryLimit: 5, retryDelay: 30, retryBackoff: true },
  push: { retryLimit: 5, retryDelay: 30, retryBackoff: true },
  receipts: { retryLimit: 3, retryDelay: 300 },
  reminder: { retryLimit: 5, retryDelay: 30, retryBackoff: true },
  refund: { retryLimit: 12, retryDelay: 60, retryBackoff: true },
  sites: { retryLimit: 1 },
  alerts: { retryLimit: 1 },
  compare: { retryLimit: 1 },
  expiry: { retryLimit: 3, retryDelay: 300 },
  holds: { retryLimit: 1 },
  cleanup: { retryLimit: 1 },
} as const;

@Injectable()
export class Jobs implements OnModuleInit, OnModuleDestroy {
  readonly boss: PgBoss;

  constructor(@Inject(ENV) env: Env) {
    this.boss = new PgBoss({ connectionString: env.DATABASE_URL, migrate: false, createSchema: false, max: 4 });
    this.boss.on("error", (e: Error) => new Logger("Jobs").error(e.name));
  }

  async onModuleInit() {
    await this.boss.start();
  }

  async onModuleDestroy() {
    await this.boss.stop({ graceful: true, timeout: 5000 });
  }

  async sendEmail(tx: Tx, job: EmailJob): Promise<void> {
    await this.boss.send("email", job, { db: fromPrisma(tx) });
  }

  async sendNotification(tx: Tx, job: NotificationJob, o: { email: boolean } = { email: true }): Promise<void> {
    // Two jobs, so that trouble with email does not send the phone message again.
    if (o.email) await this.boss.send("notification", job, { db: fromPrisma(tx) });
    await this.boss.send("push", job, { db: fromPrisma(tx) });
  }

  async planReminder(tx: Tx, job: ReminderJob, at: Date): Promise<void> {
    await this.boss.send("reminder", job, { db: fromPrisma(tx), startAfter: at });
  }

  async sendRefund(tx: Tx, job: RefundJob): Promise<void> {
    await this.boss.send("refund", job, { db: fromPrisma(tx) });
  }

  async checkReceipts(job: ReceiptJob): Promise<void> {
    await this.boss.send("receipts", job, { startAfter: 15 * 60 });
  }
}
