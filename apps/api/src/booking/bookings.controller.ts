import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from "@nestjs/common";
import {
  addDays, Availability, AvailabilityQuery, BookingInput, BookingList, BookingView, branchToday, Calendar, CalendarQuery, CancelInput, ChangeOutcomeView,
  CompleteInput, Created, MoveInput, Ok, PreviewQuery,
} from "@lms/shared";
import { Allow, Who, type Principal } from "../auth/access";
import { Database } from "../core/database";
import { RateLimit } from "../core/rate-limit";
import { notFound, parse } from "../core/errors";
import type { Prisma } from "../generated/prisma/client";
import { idFrom, studentReach, toDate } from "../people/common";
import { bookingReach, Bookings } from "./bookings.service";

const include = {
  branch: { select: { name: true, timeZone: true } }, resource: { select: { name: true } }, pickup: true,
  student: { select: { id: true, user: { select: { name: true } } } }, instructor: { select: { id: true, user: { select: { name: true } } } },
} satisfies Prisma.BookingInclude;
const show = (b: Prisma.BookingGetPayload<{ include: typeof include }>) => ({
  id: b.id, type: b.type, status: b.status, startsAt: b.startsAt.toISOString(), endsAt: b.endsAt.toISOString(),
  date: branchToday(b.branch.timeZone, b.startsAt), timeZone: b.branch.timeZone, branch: b.branch.name, car: b.resource.name,
  student: { id: b.student.id, name: b.student.user.name }, instructor: { id: b.instructor.id, name: b.instructor.user.name },
  pickup: b.pickup && `${b.pickup.street}, ${b.pickup.suburb} ${b.pickup.postcode}`, pickupId: b.pickupId, movedFromId: b.movedFromId,
  purchaseId: b.purchaseId, cancelledBy: b.cancelledBy, cancelReason: b.cancelReason,
});

@Controller()
export class BookingsController {
  constructor(@Inject(Database) private readonly db: Database, @Inject(Bookings) private readonly bookings: Bookings,
    @Inject(RateLimit) private readonly limits: RateLimit) {}

  /** Stops one login from filling and emptying the calendar all day. */
  private async limit(who: Principal) {
    if (who.role === "STUDENT") await this.limits.hit("bookings", who.schoolId, who.userId);
  }

  @Allow("bookings.change") @Get("availability")
  async availability(@Who() who: Principal, @Query() query: unknown) {
    return Availability.parse(await this.bookings.availability(who, parse(AvailabilityQuery, query)));
  }

  /** The calendar: at most one week, in each branch's own dates. */
  @Allow("bookings.view") @Get("bookings")
  async calendar(@Who() who: Principal, @Query() query: unknown) {
    const { from: asked, days, instructorId } = parse(CalendarQuery, query);
    const { schoolId, userId } = who;
    const branch = await this.db.inSchool(schoolId, (tx) => tx.branch.findFirst({
      where: { schoolId, ...(who.role === "OWNER" ? {} : { OR: [{ students: { some: { userId } } }, { instructors: { some: { userId } } }] }) }, orderBy: { id: "asc" },
    }));
    const today = branchToday(branch?.timeZone ?? "Australia/Perth"), from = asked ?? today;
    const last = addDays(from, days - 1);
    const rows = await this.db.inSchool(schoolId, (tx) => tx.booking.findMany({
      where: {
        AND: [bookingReach(who), instructorId ? { instructorId } : {}],
        status: { in: ["HELD", "CONFIRMED", "COMPLETED", "NO_SHOW"] }, startsAt: { gte: toDate(addDays(from, -1)), lt: toDate(addDays(last, 2)) },
      },
      include, orderBy: { startsAt: "asc" },
    }));
    return Calendar.parse({ from, today, items: rows.map(show).filter((b) => b.date >= from && b.date <= last) });
  }

  @Allow("availability.set") @Get("instructors/:id/affected-lessons")
  async affected(@Who() who: Principal, @Param("id") param: string) {
    const ids = await this.bookings.affected(who, param);
    const rows = await this.db.inSchool(who.schoolId, (tx) => tx.booking.findMany({ where: { schoolId: who.schoolId, id: { in: ids } }, include, orderBy: { startsAt: "asc" } }));
    return BookingList.parse({ items: rows.map(show) });
  }

  /** The latest 50 lessons, newest first. */
  @Allow("bookings.view") @Get("students/:id/bookings")
  async ofStudent(@Who() who: Principal, @Param("id") param: string) {
    const id = idFrom(param);
    const rows = await this.db.inSchool(who.schoolId, async (tx) => {
      if (!(await tx.student.findFirst({ where: { AND: [studentReach(who), { id }] }, select: { id: true } }))) throw notFound();
      return tx.booking.findMany({ where: { AND: [bookingReach(who), { studentId: id }] }, include, orderBy: { startsAt: "desc" }, take: 50 });
    });
    return BookingList.parse({ items: rows.map(show) });
  }

  @Allow("bookings.view") @Get("bookings/:id")
  async one(@Who() who: Principal, @Param("id") param: string) {
    const row = await this.db.inSchool(who.schoolId, (tx) => tx.booking.findFirst({ where: { AND: [bookingReach(who), { id: idFrom(param) }] }, include }));
    if (!row) throw notFound();
    return BookingView.parse(show(row));
  }

  @Allow("bookings.change") @Post("bookings")
  async book(@Who() who: Principal, @Body() body: unknown) {
    await this.limit(who);
    return Created.parse({ id: await this.bookings.book(who, parse(BookingInput, body)) });
  }

  @Allow("bookings.change") @Get("bookings/:id/change-preview")
  async preview(@Who() who: Principal, @Param("id") id: string, @Query() query: unknown) {
    return ChangeOutcomeView.parse(await this.bookings.preview(who, id, parse(PreviewQuery, query).by));
  }

  @Allow("bookings.change") @Post("bookings/:id/move")
  async move(@Who() who: Principal, @Param("id") id: string, @Body() body: unknown) {
    await this.limit(who);
    return Created.parse({ id: await this.bookings.move(who, id, parse(MoveInput, body)) });
  }

  @Allow("bookings.change") @Post("bookings/:id/cancel") @HttpCode(200)
  async cancel(@Who() who: Principal, @Param("id") id: string, @Body() body: unknown) {
    await this.bookings.cancel(who, id, parse(CancelInput, body));
    return Ok.parse({ ok: true });
  }

  @Allow("bookings.approve") @Post("bookings/:id/approve") @HttpCode(200)
  async approve(@Who() who: Principal, @Param("id") id: string) {
    await this.bookings.approve(who, id);
    return Ok.parse({ ok: true });
  }

  @Allow("lessons.finish") @Post("bookings/:id/no-show") @HttpCode(200)
  async noShow(@Who() who: Principal, @Param("id") id: string) {
    await this.bookings.noShow(who, id);
    return Ok.parse({ ok: true });
  }

  @Allow("lessons.finish") @Post("bookings/:id/complete") @HttpCode(200)
  async complete(@Who() who: Principal, @Param("id") id: string, @Body() body: unknown) {
    await this.bookings.complete(who, id, parse(CompleteInput, body).lostMinutes);
    return Ok.parse({ ok: true });
  }
}
