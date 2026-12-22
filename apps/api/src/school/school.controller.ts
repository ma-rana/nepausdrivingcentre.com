import { Controller, Get, Inject, Query } from "@nestjs/common";
import { AuditList, Me, PageQuery, PublicSchool, SchoolLocator } from "@lms/shared";
import { Allow, LoggedIn, Public, Who, type Principal } from "../auth/access";
import { Database } from "../core/database";
import { AppError, parse } from "../core/errors";
import { Schools } from "./schools";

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
