// A student deletes their account, inside the app. Money and lesson records stay, without a name on them.
import { Inject, Injectable } from "@nestjs/common";
import { checkPassword } from "../auth/secrets";
import { Sessions } from "../auth/sessions";
import type { Principal } from "../auth/access";
import { Bookings } from "../booking/bookings.service";
import { balance, lockStudent, pools } from "../booking/credits";
import { Database, type Tx } from "../core/database";
import { AppError, notAllowed } from "../core/errors";
import { RateLimit } from "../core/rate-limit";
import { writeAudit, writeSecurityEvent } from "../core/records";
import { Sketches } from "../progress/sketches";
import { Jobs } from "../jobs/jobs";
import { actor } from "./common";

@Injectable()
export class Deletion {
  constructor(
    @Inject(Database) private readonly db: Database, @Inject(Sessions) private readonly sessions: Sessions, @Inject(Bookings) private readonly bookings: Bookings,
    @Inject(RateLimit) private readonly limits: RateLimit, @Inject(Jobs) private readonly jobs: Jobs, @Inject(Sketches) private readonly sketches: Sketches,
  ) {}

  /** What the person is about to lose. */
  async preview(who: Principal) {
    return this.db.inSchool(who.schoolId, async (tx) => this.state(tx, who));
  }
  private async state(tx: Tx, { schoolId, userId, role }: Principal) {
    if (role !== "STUDENT") throw notAllowed(); // the school manages instructors and owners
    const student = await tx.student.findFirstOrThrow({ where: { schoolId, userId } });
    return {
      studentId: student.id, minutes: balance(await pools(tx, { schoolId, studentId: student.id, branchId: student.branchId }, new Date())),
      lessons: await tx.booking.count({ where: { schoolId, studentId: student.id, status: { in: ["HELD", "CONFIRMED"] }, startsAt: { gt: new Date() } } }),
    };
  }

  async run(who: Principal, password: string, ip: string): Promise<void> {
    const { schoolId, userId } = who;
    if (who.role !== "STUDENT") throw notAllowed();
    await this.limits.hit("twoStep", schoolId, userId, "delete");
    const user = await this.db.inSchool(schoolId, (tx) => tx.user.findFirstOrThrow({ where: { schoolId, id: userId } }));
    if (!(await checkPassword(user.passwordHash, password))) throw new AppError(403, "WRONG_PASSWORD", "The password is not correct");
    const photos: string[] = [];
    await this.db.inSchool(schoolId, async (tx) => {
      photos.length = 0;
      const { studentId } = await this.state(tx, who);
      await lockStudent(tx, schoolId, studentId);
      await this.bookings.endAll(tx, who, studentId);
      const { minutes } = await this.state(tx, who);
      const gone = "Deleted";
      await tx.address.updateMany({ where: { schoolId, studentId }, data: { label: gone, street: gone, suburb: gone, postcode: "0000" } });
      await tx.student.updateMany({ where: { schoolId, id: studentId }, data: {
        status: "LEFT", instructorId: null, emergencyName: null, emergencyPhone: null, guardianName: null, guardianPhone: null, officeNotes: null, licenceExpiresOn: null,
      } });
      await tx.booking.updateMany({ where: { schoolId, studentId, cancelReason: { not: null } }, data: { cancelReason: null } }); // the student's own words
      // What instructors wrote may name the person. The ratings stay as numbers.
      const reports = { schoolId, booking: { studentId } };
      photos.push(...(await tx.lessonReport.findMany({ where: { ...reports, sketchKey: { not: null } } })).map((r) => r.sketchKey!));
      await tx.lessonReport.updateMany({ where: reports, data: { feedback: null, sketchKey: null } });
      await tx.notification.deleteMany({ where: { schoolId, userId } });
      await tx.userToken.deleteMany({ where: { schoolId, userId } });
      await this.sessions.end(tx, schoolId, { userId }); // and the phones
      await tx.user.updateMany({ where: { schoolId, id: userId }, data: {
        name: "Deleted student", email: `deleted-${userId}@deleted.invalid`, phone: null, passwordHash: "!", status: "ANONYMIZED", anonymizedAt: new Date(),
      } });
      await writeAudit(tx, { schoolId, actor: actor(who), action: "student.deleted_account", recordType: "student", recordId: studentId, after: { unusedMinutes: minutes } });
      await writeSecurityEvent(tx, { schoolId, type: "ACCOUNT_DELETED", success: true, accountId: userId, ip });
      const owners = await tx.user.findMany({ where: { schoolId, role: "OWNER", status: "ACTIVE" }, select: { id: true } });
      const added = await tx.notification.createManyAndReturn({ data: owners.map((o) => ({
        schoolId, userId: o.id, type: "ACCOUNT_DELETED", title: "A student deleted their account", onceKey: `deleted:${studentId}`,
        body: minutes ? `${minutes} minutes of paid lesson time were not used. Check if money must go back: the activity list opens the record.` : "No lesson time was left.",
      })) });
      for (const n of added) await this.jobs.sendNotification(tx, { schoolId, notificationId: n.id });
    });
    for (const key of photos) await this.sketches.remove(schoolId, key); // only after the change is certain
  }
}
