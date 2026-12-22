import { Body, Controller, Get, HttpCode, Inject, Ip, Post } from "@nestjs/common";
import { DeletionInput, DeletionPreview, NotificationList, PushTokenInput } from "@lms/shared";
import { LoggedIn, Who, type Principal } from "../auth/access";
import { lessonOf } from "../booking/messages";
import { Database } from "../core/database";
import { Deletion } from "./deletion";
import { AppError, parse } from "../core/errors";

/** A person's own messages and phones. Nobody can reach another person's. */
@Controller("me")
export class MessagesController {
  constructor(@Inject(Database) private readonly db: Database, @Inject(Deletion) private readonly deletion: Deletion) {}

  @LoggedIn() @Get("deletion")
  async beforeDeleting(@Who() who: Principal) {
    return DeletionPreview.parse(await this.deletion.preview(who));
  }
  @LoggedIn() @Post("deletion") @HttpCode(200)
  async deleteAccount(@Who() who: Principal, @Body() body: unknown, @Ip() ip: string) {
    await this.deletion.run(who, parse(DeletionInput, body).password, ip);
    return { ok: true };
  }

  /** The app sends this after each start. A phone belongs to the last person who logged in on it. */
  @LoggedIn() @Post("push-tokens") @HttpCode(200)
  async phone(@Who() { schoolId, userId, audience }: Principal, @Body() body: unknown) {
    const { token } = parse(PushTokenInput, body);
    if (audience !== "SCHOOL_APP") throw new AppError(403, "APP_ONLY", "Only the app can do this");
    await this.db.inSchool(schoolId, async (tx) => {
      const moved = await tx.pushToken.updateMany({ where: { schoolId, token }, data: { userId } });
      if (moved.count) return;
      await tx.pushToken.createMany({ data: { schoolId, userId, token }, skipDuplicates: true });
      const old = await tx.pushToken.findMany({ where: { schoolId, userId }, orderBy: { id: "desc" }, skip: 10, select: { id: true } });
      if (old.length) await tx.pushToken.deleteMany({ where: { schoolId, id: { in: old.map((o) => o.id) } } });
    });
    return { ok: true };
  }

  @LoggedIn() @Get("notifications")
  async list(@Who() { schoolId, userId }: Principal) {
    const rows = await this.db.inSchool(schoolId, (tx) => tx.notification.findMany({ where: { schoolId, userId }, orderBy: { id: "desc" }, take: 50 }));
    return NotificationList.parse({ items: rows.map((n) => ({ ...n, createdAt: n.createdAt.toISOString(), read: !!n.readAt, bookingId: lessonOf(n.onceKey) })) });
  }

  @LoggedIn() @Post("notifications/read") @HttpCode(200)
  async read(@Who() { schoolId, userId }: Principal) {
    await this.db.inSchool(schoolId, (tx) => tx.notification.updateMany({ where: { schoolId, userId, readAt: null }, data: { readAt: new Date() } }));
    return { ok: true };
  }
}
