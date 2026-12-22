import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, Query } from "@nestjs/common";
import {
  AddressInput, assertTransition, branchToday, Created, LicenceCheck, Ok, PageQuery, STUDENT_TRANSITIONS, StudentCreate, StudentDetail,
  StudentList, StudentPlacement, StudentStatus, StudentStatusChange, StudentUpdate,
} from "@lms/shared";
import { Allow, Who, type Principal } from "../auth/access";
import { lockStudent, moveCredit } from "../booking/credits";
import { Database, type Tx } from "../core/database";
import { AppError, notFound, parse } from "../core/errors";
import { writeAudit } from "../core/records";
import type { Prisma } from "../generated/prisma/client";
import { Jobs } from "../jobs/jobs";
import { actor, changed, day, idFrom, newUser, requireInstructorRoom, requireOpen, requireRoom, studentReach, toDate } from "./common";

const listSelect = {
  id: true, status: true, user: { select: { name: true, email: true } }, branch: { select: { name: true } },
} satisfies Prisma.StudentSelect;
const Filter = PageQuery.extend({ status: StudentStatus.optional() });
const ok = { ok: true } as const;

@Controller("students")
export class StudentsController {
  constructor(@Inject(Database) private readonly db: Database, @Inject(Jobs) private readonly jobs: Jobs) {}

  @Allow("students.view") @Get()
  async list(@Who() who: Principal, @Query() query: unknown) {
    const { cursor, limit, status } = parse(Filter, query);
    const rows = await this.db.inSchool(who.schoolId, (tx) => tx.student.findMany({
      where: { AND: [studentReach(who), cursor ? { id: { gt: cursor } } : {}, status ? { status } : {}] },
      select: listSelect, orderBy: { id: "asc" }, take: limit + 1,
    }));
    const items = rows.slice(0, limit).map(({ user, branch, ...s }) => ({ ...s, ...user, branch: branch.name }));
    return StudentList.parse({ items, nextCursor: rows.length > limit ? items.at(-1)!.id : null });
  }

  /** 404, not 403, for a student outside this person's reach: ids cannot be tested. */
  @Allow("students.view") @Get(":id")
  async detail(@Who() who: Principal, @Param("id") param: string) {
    const s = await this.db.inSchool(who.schoolId, (tx) => tx.student.findFirst({
      where: { AND: [studentReach(who), { id: idFrom(param) }] },
      include: { user: true, branch: true, instructor: { include: { user: { select: { name: true } } } }, addresses: { orderBy: { id: "asc" } } },
    }));
    if (!s) throw notFound();
    const { officeNotes, ...rest } = s;
    return StudentDetail.parse({
      ...rest, name: s.user.name, email: s.user.email, phone: s.user.phone,
      instructor: s.instructor && { id: s.instructor.id, name: s.instructor.user.name },
      licenceCheckedAt: s.licenceCheckedAt?.toISOString() ?? null, licenceExpiresOn: s.licenceExpiresOn && day(s.licenceExpiresOn),
      ...(who.role === "OWNER" ? { officeNotes } : {}),
    });
  }

  @Allow("students.manage") @Post()
  async create(@Who() who: Principal, @Body() body: unknown) {
    const { under18: _, name, email, phone, ...input } = parse(StudentCreate, body);
    const { schoolId } = who;
    return Created.parse(await this.db.inSchool(schoolId, async (tx) => {
      await requireOpen(tx, schoolId);
      await this.activeBranch(tx, schoolId, input.branchId);
      const user = await newUser(tx, { schoolId, name, email, phone, role: "STUDENT" });
      const student = await tx.student.create({ data: { ...input, schoolId, userId: user.id } });
      await writeAudit(tx, { schoolId, actor: actor(who), action: "student.added", recordType: "student", recordId: student.id });
      await this.jobs.sendEmail(tx, { schoolId, userId: user.id, template: "INVITE" });
      return student;
    }));
  }

  @Allow("students.manage") @Put(":id")
  async update(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const { under18: _, name, phone, ...input } = parse(StudentUpdate, body);
    const { schoolId } = who;
    await this.db.inSchool(schoolId, async (tx) => {
      const s = await this.find(tx, who, param);
      await tx.user.updateMany({ where: { schoolId, id: s.userId }, data: { name, phone } });
      await tx.student.updateMany({ where: { schoolId, id: s.id }, data: input });
      const fields = [...changed(s, input), ...changed(s.user, { name, phone })];
      await writeAudit(tx, { schoolId, actor: actor(who), action: "student.changed", recordType: "student", recordId: s.id, after: { fields } });
    });
    return Ok.parse(ok);
  }

  /** Records THAT the licence was checked, by whom and when. Its number and photo are never accepted. */
  @Allow("licence.check") @Post(":id/licence-check") @HttpCode(200)
  async licence(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const { expiresOn } = parse(LicenceCheck, body);
    const { schoolId } = who;
    await this.db.inSchool(schoolId, async (tx) => {
      const s = await this.find(tx, who, param);
      if (expiresOn < branchToday(s.branch.timeZone)) throw new AppError(400, "LICENCE_EXPIRED", "This licence has already expired");
      await tx.student.updateMany({
        where: { schoolId, id: s.id }, data: { licenceCheckedAt: new Date(), licenceCheckedById: who.userId, licenceExpiresOn: toDate(expiresOn) },
      });
      await writeAudit(tx, { schoolId, actor: actor(who), action: "student.licence_checked", recordType: "student", recordId: s.id, after: { expiresOn } });
    });
    return Ok.parse(ok);
  }

  /** Approving a student is changing PENDING to ACTIVE. */
  @Allow("students.manage") @Post(":id/status") @HttpCode(200)
  async status(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const { status } = parse(StudentStatusChange, body);
    const { schoolId } = who;
    await this.db.inSchool(schoolId, async (tx) => {
      const s = await this.find(tx, who, param);
      try {
        assertTransition(STUDENT_TRANSITIONS, s.status, status);
      } catch {
        throw new AppError(409, "STATUS_NOT_POSSIBLE", "The student's status cannot change this way");
      }
      if (status === "ACTIVE") {
        await requireOpen(tx, schoolId);
        await this.activeBranch(tx, schoolId, s.branchId);
        if (!s.licenceCheckedAt || !s.licenceExpiresOn || day(s.licenceExpiresOn) < branchToday(s.branch.timeZone)) {
          throw new AppError(409, "LICENCE_NOT_CHECKED", "Check the learner licence first");
        }
        await requireRoom(tx, schoolId, "ACTIVE_STUDENTS");
        if (s.instructorId) await requireInstructorRoom(tx, schoolId, s.instructorId, 1);
      }
      const saved = await tx.student.updateMany({ where: { schoolId, id: s.id, status: s.status }, data: { status } });
      if (saved.count !== 1) throw new AppError(409, "CHANGED_MEANWHILE", "Someone else changed this student. Please look again.");
      await writeAudit(tx, { schoolId, actor: actor(who), action: "student.status", recordType: "student", recordId: s.id, before: { status: s.status }, after: { status } });
    });
    return Ok.parse(ok);
  }

  /** The office chooses the branch and the instructor. */
  @Allow("students.manage") @Put(":id/placement")
  async place(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const { branchId, instructorId } = parse(StudentPlacement, body);
    const { schoolId } = who;
    await this.db.inSchool(schoolId, async (tx) => {
      await lockStudent(tx, schoolId, (await this.find(tx, who, param)).id);
      const s = await this.find(tx, who, param);
      if (branchId !== s.branchId) {
        await this.activeBranch(tx, schoolId, branchId);
        if (await tx.booking.count({ where: { schoolId, studentId: s.id, status: { in: ["HELD", "CONFIRMED"] }, startsAt: { gt: new Date() } } })) {
          throw new AppError(409, "HAS_BOOKINGS", "Cancel this student's upcoming lessons first");
        }
        await moveCredit(tx, { schoolId, studentId: s.id, branchId: s.branchId }, branchId, who.userId);
      }
      if (instructorId && instructorId !== s.instructorId) {
        const instructor = await tx.instructor.findFirst({
          where: { schoolId, id: instructorId, branchId, user: { status: "ACTIVE" } }, include: { resources: { where: { active: true } } },
        });
        if (!instructor) throw new AppError(400, "INSTRUCTOR_NOT_FOUND", "Choose an instructor from this branch");
        if (instructor.resources.length && !instructor.resources.some((r) => r.transmission === s.transmission)) {
          throw new AppError(409, "WRONG_TRANSMISSION", `This instructor has no ${s.transmission.toLowerCase()} car`);
        }
        await requireInstructorRoom(tx, schoolId, instructorId, s.status === "ACTIVE" ? 1 : 0);
      } else if (instructorId && branchId !== s.branchId) {
        throw new AppError(400, "INSTRUCTOR_NOT_FOUND", "Choose an instructor from the new branch");
      }
      await tx.student.updateMany({ where: { schoolId, id: s.id }, data: { branchId, instructorId } });
      await writeAudit(tx, {
        schoolId, actor: actor(who), action: "student.placed", recordType: "student", recordId: s.id,
        before: { branchId: s.branchId, instructorId: s.instructorId }, after: { branchId, instructorId },
      });
    });
    return Ok.parse(ok);
  }

  @Allow("addresses.change") @Post(":id/addresses")
  async addAddress(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const input = parse(AddressInput, body), { schoolId } = who;
    return Created.parse(await this.db.inSchool(schoolId, async (tx) => {
      const s = await this.find(tx, who, param);
      if (await tx.address.count({ where: { schoolId, studentId: s.id } }) >= 10) throw new AppError(409, "TOO_MANY_ADDRESSES", "Remove an old address first");
      const address = await tx.address.create({ data: { ...input, schoolId, studentId: s.id } });
      await writeAudit(tx, { schoolId, actor: actor(who), action: "student.address_added", recordType: "student", recordId: s.id });
      return address;
    }));
  }

  @Allow("addresses.change") @Delete(":id/addresses/:addressId")
  async removeAddress(@Who() who: Principal, @Param("id") param: string, @Param("addressId") address: string) {
    const { schoolId } = who;
    await this.db.inSchool(schoolId, async (tx) => {
      const s = await this.find(tx, who, param);
      const where = { schoolId, id: idFrom(address), studentId: s.id };
      if (await tx.booking.count({ where: { schoolId, pickupId: where.id } })) throw new AppError(409, "ADDRESS_IN_USE", "This address belongs to a lesson");
      if ((await tx.address.deleteMany({ where })).count !== 1) throw notFound();
      await writeAudit(tx, { schoolId, actor: actor(who), action: "student.address_removed", recordType: "student", recordId: s.id });
    });
    return Ok.parse(ok);
  }

  private async find(tx: Tx, who: Principal, param: string) {
    const s = await tx.student.findFirst({
      where: { AND: [studentReach(who), { id: idFrom(param) }] },
      include: { branch: { select: { timeZone: true } }, user: { select: { name: true, phone: true } } },
    });
    if (!s) throw notFound();
    return s;
  }

  private async activeBranch(tx: Tx, schoolId: string, id: string) {
    if (!(await tx.branch.findFirst({ where: { schoolId, id, status: "ACTIVE" } }))) {
      throw new AppError(400, "BRANCH_NOT_FOUND", "Choose an open branch");
    }
  }
}
