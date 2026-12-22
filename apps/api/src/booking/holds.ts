import { Inject, Injectable } from "@nestjs/common";
import { Database } from "../core/database";
import { Bookings } from "./bookings.service";

/** Runs every minute: a lesson nobody confirmed in time becomes free again. */
@Injectable()
export class Holds {
  constructor(@Inject(Database) private readonly db: Database, @Inject(Bookings) private readonly bookings: Bookings) {}

  async run(): Promise<void> {
    const schools = await this.db.platform.school.findMany({ where: { status: { not: "CLOSED" } }, select: { id: true } });
    for (const { id } of schools) await this.runFor(id);
  }
  async runFor(schoolId: string): Promise<void> {
    const ended = await this.db.inSchool(schoolId, (tx) => tx.booking.findMany({ where: { schoolId, status: "HELD", heldUntil: { lte: new Date() } }, select: { id: true, studentId: true }, take: 100 }));
    for (const b of ended) await this.bookings.releaseEnded(schoolId, b);
  }
}
