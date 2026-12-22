import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put } from "@nestjs/common";
import {
  ActiveChange, branchTimeToUtc, branchToday, Created, DateOnly, DayHours, InstructorCreate, InstructorDetail, InstructorFields, InstructorList,
  MoveStudents, Ok, ServiceAreas, TimeOffInput, VehicleCreate, VehicleInput, WeeklyHours,
} from "@lms/shared";
import type { z } from "zod";
import { Allow, Who, type Principal } from "../auth/access";
import { Sessions } from "../auth/sessions";
import { Database, type Tx } from "../core/database";
import { AppError, notFound, parse } from "../core/errors";
import { writeAudit } from "../core/records";
import type { Prisma, TimeOff } from "../generated/prisma/client";
import { Jobs } from "../jobs/jobs";
import { actor, changed, day, idFrom, instructorReach, newUser, requireInstructorRoom, requireRoom, studentsPerInstructor, toDate } from "./common";

const ok = { ok: true } as const;
const upcoming = () => ({ where: { endsAt: { gt: new Date() } }, orderBy: { startsAt: "asc" } }) as const;
const showTimeOff = (t: TimeOff) => ({ id: t.id, reason: t.reason, startsAt: t.startsAt.toISOString(), endsAt: t.endsAt.toISOString() });
const dates = <T extends { registrationExpiresOn: string | null; insuranceExpiresOn: string | null }>(v: T) => ({
  ...v, registrationExpiresOn: v.registrationExpiresOn && toDate(v.registrationExpiresOn), insuranceExpiresOn: v.insuranceExpiresOn && toDate(v.insuranceExpiresOn),
});
const activeStudents = { select: { students: { where: { status: "ACTIVE" } } } } satisfies Prisma.InstructorCountOutputTypeDefaultArgs;

@Controller()
export class InstructorsController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(Sessions) private readonly sessions: Sessions,
  ) {}

  @Allow("instructors.view") @Get("instructors")
  async list(@Who() who: Principal) {
    const { schoolId } = who;
    return InstructorList.parse(await this.db.inSchool(schoolId, async (tx) => {
      const rows = await tx.instructor.findMany({
        where: instructorReach(who), orderBy: { id: "asc" },
        include: { user: { select: { name: true, status: true } }, branch: { select: { name: true } }, resources: { where: { active: true } }, _count: activeStudents },
      });
      const usual = new Map<string, number>();
      for (const id of new Set(rows.map((r) => r.branchId))) usual.set(id, await studentsPerInstructor(tx, schoolId, id));
      return {
        items: rows.map((i) => ({
          id: i.id, name: i.user.name, active: i.user.status === "ACTIVE", branchId: i.branchId, branch: i.branch.name,
          licenceExpiresOn: day(i.licenceExpiresOn), students: i._count.students, maxStudents: i.maxActiveStudents ?? usual.get(i.branchId),
          cars: i.resources.map((r) => `${r.name} (${r.transmission.toLowerCase()})`),
        })),
      };
    }));
  }

  @Allow("instructors.view") @Get("instructors/:id")
  async detail(@Who() who: Principal, @Param("id") param: string) {
    return InstructorDetail.parse(await this.db.inSchool(who.schoolId, async (tx) => {
      const i = await tx.instructor.findFirst({
        where: { AND: [instructorReach(who), { id: idFrom(param) }] },
        include: {
          user: { select: { name: true, email: true, phone: true, status: true } }, branch: { select: { name: true, timeZone: true } },
          instructorHours: { orderBy: [{ weekday: "asc" }, { startTime: "asc" }] }, timeOffs: upcoming(),
          instructorDays: { orderBy: [{ date: "asc" }, { startTime: "asc" }] }, serviceAreas: { orderBy: { suburb: "asc" } },
          resources: { include: { timeOffs: upcoming() }, orderBy: { id: "asc" } }, _count: activeStudents,
        },
      });
      if (!i) throw notFound();
      const today = branchToday(i.branch.timeZone);
      const days = new Map<string, { startTime: string; endTime: string }[]>();
      for (const d of i.instructorDays) {
        const date = day(d.date);
        if (date < today) continue;
        const ranges = days.get(date) ?? [];
        if (d.startTime && d.endTime) ranges.push({ startTime: d.startTime, endTime: d.endTime });
        days.set(date, ranges);
      }
      return {
        ...i, ...i.user, active: i.user.status === "ACTIVE", branch: i.branch.name, timeZone: i.branch.timeZone,
        licenceExpiresOn: day(i.licenceExpiresOn), students: i._count.students,
        maxStudents: i.maxActiveStudents ?? (await studentsPerInstructor(tx, who.schoolId, i.branchId)),
        hours: i.instructorHours, areas: i.serviceAreas, timeOff: i.timeOffs.map(showTimeOff),
        days: [...days].map(([date, ranges]) => ({ date, ranges })),
        vehicles: i.resources.map((r) => ({
          id: r.id, instructorId: i.id, name: r.name, registration: r.registration, transmission: r.transmission, active: r.active,
          registrationExpiresOn: r.registrationExpiresOn && day(r.registrationExpiresOn),
          insuranceExpiresOn: r.insuranceExpiresOn && day(r.insuranceExpiresOn), timeOff: r.timeOffs.map(showTimeOff),
        })),
      };
    }));
  }

  @Allow("instructors.manage") @Post("instructors")
  async create(@Who() who: Principal, @Body() body: unknown) {
    const { name, email, phone, licenceExpiresOn, ...input } = parse(InstructorCreate, body);
    const { schoolId } = who;
    return Created.parse(await this.db.inSchool(schoolId, async (tx) => {
      await requireRoom(tx, schoolId, "INSTRUCTORS");
      const branch = await tx.branch.findFirst({ where: { schoolId, id: input.branchId, status: "ACTIVE" } });
      if (!branch) throw new AppError(400, "BRANCH_NOT_FOUND", "Choose an open branch");
      const user = await newUser(tx, { schoolId, name, email, phone, role: "INSTRUCTOR" });
      const instructor = await tx.instructor.create({ data: { ...input, schoolId, userId: user.id, licenceExpiresOn: toDate(licenceExpiresOn) } });
      await writeAudit(tx, { schoolId, actor: actor(who), action: "instructor.added", recordType: "instructor", recordId: instructor.id });
      await this.jobs.sendEmail(tx, { schoolId, userId: user.id, template: "INVITE" });
      return instructor;
    }));
  }

  @Allow("instructors.manage") @Put("instructors/:id")
  async update(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const { name, phone, licenceExpiresOn, ...rest } = parse(InstructorFields, body);
    const input = { ...rest, licenceExpiresOn: toDate(licenceExpiresOn) };
    return this.change(who, param, async (tx, i) => {
      await tx.user.updateMany({ where: { schoolId: i.schoolId, id: i.userId }, data: { name, phone } });
      await tx.instructor.updateMany({ where: { schoolId: i.schoolId, id: i.id }, data: input });
      return { action: "instructor.changed", after: { fields: [...changed(i, input), ...changed(i.user, { name, phone })] } };
    });
  }

  /** Someone who leaves loses access at once. Their students must have been moved first. */
  @Allow("instructors.manage") @Post("instructors/:id/active") @HttpCode(200)
  async active(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const { active } = parse(ActiveChange, body);
    return this.change(who, param, async (tx, { schoolId, id, userId, user }) => {
      if (active && user.status !== "ACTIVE") await requireRoom(tx, schoolId, "INSTRUCTORS");
      if (!active) {
        if (await tx.student.count({ where: { schoolId, instructorId: id, status: { in: ["PENDING", "ACTIVE", "ON_HOLD"] } } })) {
          throw new AppError(409, "INSTRUCTOR_HAS_STUDENTS", "Move this instructor's students to someone else first");
        }
        await this.sessions.end(tx, schoolId, { userId });
      }
      await tx.user.updateMany({ where: { schoolId, id: userId }, data: { status: active ? "ACTIVE" : "DISABLED" } });
      return { action: "instructor.active", after: { active } };
    });
  }

  @Allow("instructors.manage") @Post("instructors/:id/move-students") @HttpCode(200)
  async moveStudents(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const { toInstructorId: toId } = parse(MoveStudents, body);
    return this.change(who, param, async (tx, { schoolId, id, branchId }) => {
      const to = await tx.instructor.findFirst({
        where: { schoolId, id: toId, branchId, user: { status: "ACTIVE" } }, include: { resources: { where: { active: true } } },
      });
      if (!to || toId === id) throw new AppError(400, "INSTRUCTOR_NOT_FOUND", "Choose another instructor from the same branch");
      const students = await tx.student.findMany({ where: { schoolId, instructorId: id, status: { in: ["PENDING", "ACTIVE", "ON_HOLD"] } } });
      if (to.resources.length && students.some((s) => !to.resources.some((r) => r.transmission === s.transmission))) {
        throw new AppError(409, "WRONG_TRANSMISSION", "Some students need a car this instructor does not have. Move them one by one.");
      }
      await requireInstructorRoom(tx, schoolId, toId, students.filter((s) => s.status === "ACTIVE").length);
      await tx.student.updateMany({ where: { schoolId, id: { in: students.map((s) => s.id) } }, data: { instructorId: toId } });
      return { action: "instructor.students_moved", after: { toInstructorId: toId, students: students.map((s) => s.id) } };
    });
  }

  // --- Working times: the instructor's own, or any of them for the owner ---

  @Allow("availability.set") @Put("instructors/:id/hours")
  async hours(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const { days } = parse(WeeklyHours, body);
    return this.change(who, param, async (tx, { schoolId, id }) => {
      await tx.instructorHours.deleteMany({ where: { schoolId, instructorId: id } });
      await tx.instructorHours.createMany({
        data: days.flatMap(({ weekday, ranges }) => ranges.map((r) => ({ ...r, weekday, schoolId, instructorId: id }))),
      });
      return { action: "instructor.hours", after: { days } };
    });
  }

  @Allow("availability.set") @Put("instructors/:id/days/:date")
  async oneDay(@Who() who: Principal, @Param("id") param: string, @Param("date") dateParam: string, @Body() body: unknown) {
    const date = parse(DateOnly, dateParam), { ranges } = parse(DayHours, body);
    return this.change(who, param, async (tx, { schoolId, id, branch }) => {
      if (date < branchToday(branch.timeZone)) throw new AppError(400, "DATE_IN_PAST", "Choose today or a later day");
      await tx.instructorDay.deleteMany({ where: { schoolId, instructorId: id, date: toDate(date) } });
      const rows: { startTime: string | null; endTime: string | null }[] = ranges?.length ? ranges : [{ startTime: null, endTime: null }];
      if (ranges) await tx.instructorDay.createMany({ data: rows.map((r) => ({ ...r, schoolId, instructorId: id, date: toDate(date) })) });
      return { action: "instructor.day", after: { date, ranges } };
    });
  }

  @Allow("availability.set") @Post("instructors/:id/time-off")
  async timeOff(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const input = parse(TimeOffInput, body);
    return this.change(who, param, async (tx, { schoolId, id, branch }) => {
      const times = this.period(input, branch.timeZone);
      await tx.timeOff.create({ data: { ...times, schoolId, instructorId: id } });
      return { action: "instructor.time_off_added", after: { from: times.startsAt.toISOString(), to: times.endsAt.toISOString() } };
    });
  }

  @Allow("availability.set") @Delete("instructors/:id/time-off/:timeOffId")
  async removeTimeOff(@Who() who: Principal, @Param("id") param: string, @Param("timeOffId") timeOff: string) {
    return this.change(who, param, async (tx, { schoolId, id }) => {
      const { count } = await tx.timeOff.deleteMany({ where: { schoolId, id: idFrom(timeOff), OR: [{ instructorId: id }, { resource: { instructorId: id } }] } });
      if (count !== 1) throw notFound();
      return { action: "instructor.time_off_removed", after: {} };
    });
  }

  @Allow("instructors.manage") @Put("instructors/:id/areas")
  async areas(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const { areas } = parse(ServiceAreas, body);
    return this.change(who, param, async (tx, { schoolId, id }) => {
      await tx.serviceArea.deleteMany({ where: { schoolId, instructorId: id } });
      await tx.serviceArea.createMany({ data: areas.map((a) => ({ ...a, schoolId, instructorId: id })), skipDuplicates: true });
      return { action: "instructor.areas", after: { count: areas.length } };
    });
  }

  // --- Cars. Each belongs to one instructor ---

  @Allow("instructors.manage") @Post("vehicles")
  async addVehicle(@Who() who: Principal, @Body() body: unknown) {
    const { instructorId, ...input } = parse(VehicleCreate, body);
    return this.change(who, instructorId, async (tx, { schoolId }) => {
      const car = await tx.resource.create({ data: { ...dates(input), schoolId, instructorId } });
      return { action: "vehicle.added", after: { vehicleId: car.id, transmission: input.transmission } };
    });
  }

  @Allow("instructors.manage") @Put("vehicles/:id")
  async updateVehicle(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const input = dates(parse(VehicleInput, body));
    const car = await this.vehicle(who, param);
    return this.change(who, car.instructorId, async (tx, { schoolId }) => {
      await tx.resource.updateMany({ where: { schoolId, id: car.id }, data: input });
      return { action: "vehicle.changed", after: { vehicleId: car.id, fields: changed(car, input) } };
    });
  }

  @Allow("instructors.manage") @Post("vehicles/:id/time-off")
  async vehicleTimeOff(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const input = parse(TimeOffInput, body);
    const car = await this.vehicle(who, param);
    return this.change(who, car.instructorId, async (tx, { schoolId, branch }) => {
      await tx.timeOff.create({ data: { ...this.period(input, branch.timeZone), schoolId, resourceId: car.id } });
      return { action: "vehicle.time_off_added", after: { vehicleId: car.id } };
    });
  }

  private async vehicle(who: Principal, param: string) {
    const car = await this.db.inSchool(who.schoolId, (tx) => tx.resource.findFirst({ where: { schoolId: who.schoolId, id: idFrom(param) } }));
    if (!car) throw notFound();
    return car;
  }

  private period(t: z.output<typeof TimeOffInput>, timeZone: string) {
    const startsAt = branchTimeToUtc(t.fromDate, t.fromTime, timeZone), endsAt = branchTimeToUtc(t.toDate, t.toTime, timeZone);
    if (!startsAt || !endsAt) throw new AppError(400, "TIME_DOES_NOT_EXIST", "The clock skips this time when daylight saving starts");
    if (endsAt <= new Date()) throw new AppError(400, "DATE_IN_PAST", "This time is in the past");
    return { startsAt, endsAt, reason: t.reason };
  }

  /** Finds the instructor within this person's reach, makes the change and records it, all together. */
  private async change(
    who: Principal, param: string,
    work: (tx: Tx, i: Prisma.InstructorGetPayload<{ include: { user: true; branch: true } }>) => Promise<{ action: string; after: Prisma.InputJsonObject }>,
  ) {
    await this.db.inSchool(who.schoolId, async (tx) => {
      const instructor = await tx.instructor.findFirst({
        where: { AND: [instructorReach(who), { id: idFrom(param) }] }, include: { user: true, branch: true },
      });
      if (!instructor) throw notFound();
      const { action, after } = await work(tx, instructor);
      await writeAudit(tx, { schoolId: who.schoolId, actor: actor(who), action, recordType: "instructor", recordId: instructor.id, after });
    });
    return Ok.parse(ok);
  }
}
