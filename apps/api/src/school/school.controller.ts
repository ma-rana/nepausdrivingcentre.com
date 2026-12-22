import { Controller, Get, Inject, Param, Query } from "@nestjs/common";
import { AuditList, Me, PageQuery, PublicSchool, SchoolLocator, StudentList, StudentSummary } from "@lms/shared";
import { z } from "zod";
import { Allow, LoggedIn, Public, Who, type Principal } from "../auth/access";
import { Database } from "../core/database";
import { AppError, notFound, parse } from "../core/errors";
import type { Prisma } from "../generated/prisma/client";
import { Schools } from "./schools";

const studentSelect = {
  id: true, status: true, user: { select: { name: true, email: true } }, branch: { select: { name: true } },
} satisfies Prisma.StudentSelect;
const summary = (s: Prisma.StudentGetPayload<{ select: typeof studentSelect }>) =>
  ({ id: s.id, status: s.status, name: s.user.name, email: s.user.email, branch: s.branch.name });

/** Which students this person may see. Row-level security has already removed other schools. */
function reach(who: Principal): Prisma.StudentWhereInput {
  const { schoolId, userId } = who;
  if (who.scope === "ALL") return { schoolId };
  if (who.scope === "ASSIGNED") return { schoolId, instructor: { userId } };
  return { schoolId, userId };
}

@Controller()
export class SchoolController {
  constructor(@Inject(Database) private readonly db: Database, @Inject(Schools) private readonly schools: Schools) {}

  @Public() @Get("health")
  async health() {
    try {
      await Promise.all([this.db.withoutSchool.$queryRaw`SELECT 1`, this.db.platform.$queryRaw`SELECT 1`]);
    } catch {
      throw new AppError(503, "DATABASE_DOWN", "The database is not available");
    }
    return { ok: true };
  }

  /** For the registration form. */
  @Public() @Get("schools/public")
  async publicSchool(@Query() query: unknown) {
    const { id: schoolId, name } = await this.schools.find(parse(SchoolLocator, query));
    const branches = await this.db.inSchool(schoolId, (tx) =>
      tx.branch.findMany({ where: { schoolId, status: "ACTIVE" }, select: { id: true, name: true, city: true }, orderBy: { name: "asc" } }));
    return PublicSchool.parse({ id: schoolId, name, branches });
  }

  @LoggedIn() @Get("me")
  async me(@Who() { schoolId, userId }: Principal) {
    return Me.parse(await this.db.inSchool(schoolId, (tx) => tx.user.findFirst({
      where: { schoolId, id: userId },
      select: { id: true, name: true, email: true, role: true, school: { select: { id: true, name: true, status: true } } },
    })));
  }

  @Allow("students.view") @Get("students")
  async students(@Who() who: Principal, @Query() query: unknown) {
    const { cursor, limit } = parse(PageQuery, query);
    const rows = await this.db.inSchool(who.schoolId, (tx) => tx.student.findMany({
      where: { ...reach(who), ...(cursor ? { id: { gt: cursor } } : {}) },
      select: studentSelect, orderBy: { id: "asc" }, take: limit + 1,
    }));
    const items = rows.slice(0, limit).map(summary);
    return StudentList.parse({ items, nextCursor: rows.length > limit ? items.at(-1)!.id : null });
  }

  /** 404, not 403, for a student outside this person's reach: ids cannot be tested. */
  @Allow("students.view") @Get("students/:id")
  async student(@Who() who: Principal, @Param("id") param: string) {
    const id = z.uuid().safeParse(param).data;
    const row = id && await this.db.inSchool(who.schoolId, (tx) =>
      tx.student.findFirst({ where: { AND: [reach(who), { id }] }, select: studentSelect }));
    if (!row) throw notFound();
    return StudentSummary.parse(summary(row));
  }

  @Allow("audit.view") @Get("audit-log")
  async audit(@Who() { schoolId }: Principal, @Query() query: unknown) {
    const { cursor, limit } = parse(PageQuery, query);
    const rows = await this.db.inSchool(schoolId, (tx) => tx.auditLog.findMany({
      where: { schoolId, ...(cursor ? { id: { lt: cursor } } : {}) }, orderBy: { id: "desc" }, take: limit + 1,
    }));
    const items = rows.slice(0, limit).map((r) => ({ ...r, at: r.createdAt.toISOString() }));
    return AuditList.parse({ items, nextCursor: rows.length > limit ? items.at(-1)!.id : null });
  }
}
