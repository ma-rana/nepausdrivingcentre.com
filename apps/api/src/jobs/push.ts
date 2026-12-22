// Messages to phones, through Expo's push service. It gets the title, the text and the lesson's id only.
import { Inject, Injectable, Logger } from "@nestjs/common";
import { z } from "zod";
import { lessonOf } from "../booking/messages";
import { Database, ENV } from "../core/database";
import type { Env } from "../env";
import { Jobs, type NotificationJob, type ReceiptJob } from "./jobs";

const Result = z.object({ status: z.enum(["ok", "error"]), id: z.string().optional(), details: z.object({ error: z.string().optional() }).nullish() });
const gone = (r: z.output<typeof Result> | undefined) => r?.status === "error" && r.details?.error === "DeviceNotRegistered";

@Injectable()
export class Push {
  constructor(@Inject(ENV) private readonly env: Env, @Inject(Database) private readonly db: Database, @Inject(Jobs) private readonly jobs: Jobs) {}

  async send({ schoolId, notificationId }: NotificationJob): Promise<void> {
    const found = await this.db.inSchool(schoolId, async (tx) => {
      const n = await tx.notification.findFirst({ where: { schoolId, id: notificationId, user: { status: "ACTIVE" } } });
      // A phone whose login has ended gets nothing.
      const loggedIn = n && await tx.refreshToken.count({ where: { schoolId, userId: n.userId, audience: "SCHOOL_APP", revokedAt: null, expiresAt: { gt: new Date() } } });
      if (!loggedIn) return null;
      return { n, phones: await tx.pushToken.findMany({ where: { schoolId, userId: n.userId }, orderBy: { id: "desc" }, take: 10 }) };
    });
    if (!found?.phones.length) return;
    const { n, phones } = found;
    const answer = await this.request("send", phones.map((p) => ({
      to: p.token, title: n.title, body: n.body, sound: "default", channelId: "lessons", data: { bookingId: lessonOf(n.onceKey) },
    })));
    const results = z.object({ data: z.array(Result) }).parse(answer).data;
    await this.remove(schoolId, phones.filter((_, i) => gone(results[i])).map((p) => p.id));
    const tickets = phones.flatMap((p, i) => (results[i]?.id ? [{ ticket: results[i].id, phoneId: p.id }] : []));
    if (tickets.length) await this.jobs.checkReceipts({ schoolId, tickets });
  }

  /** Expo says a little later whether Apple or Google knows the phone. An unknown phone is removed. */
  async receipts({ schoolId, tickets }: ReceiptJob): Promise<void> {
    const { data } = z.object({ data: z.record(z.string(), Result) }).parse(await this.request("getReceipts", { ids: tickets.map((t) => t.ticket) }));
    for (const t of tickets) {
      const r = data[t.ticket];
      if (r?.status === "error" && !gone(r)) new Logger("Push").warn(`Not delivered: ${r.details?.error ?? "unknown"}`);
    }
    await this.remove(schoolId, tickets.filter((t) => gone(data[t.ticket])).map((t) => t.phoneId));
  }

  private async remove(schoolId: string, ids: string[]): Promise<void> {
    if (ids.length) await this.db.inSchool(schoolId, (tx) => tx.pushToken.deleteMany({ where: { schoolId, id: { in: ids } } }));
  }

  /** Tests replace this. */
  async request(path: "send" | "getReceipts", body: unknown): Promise<unknown> {
    if (this.env.PUSH_TRANSPORT === "console") {
      if (this.env.NODE_ENV === "development") new Logger("Push").log(`Would send to ${Array.isArray(body) ? body.length : 0} phone(s)`);
      return { data: Array.isArray(body) ? body.map(() => ({ status: "ok" })) : {} };
    }
    const res = await fetch(`https://exp.host/--/api/v2/push/${path}`, {
      method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
      headers: { "content-type": "application/json", accept: "application/json", ...(this.env.EXPO_ACCESS_TOKEN ? { authorization: `Bearer ${this.env.EXPO_ACCESS_TOKEN}` } : {}) },
    });
    if (!res.ok) throw new Error(`Expo push answered ${res.status}`); // the job tries again
    return res.json();
  }
}
