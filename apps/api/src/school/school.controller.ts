import { Controller, Get, Inject, Query } from "@nestjs/common";
import { AuditList, Me, PageQuery, PublicSchool, SchoolLocator } from "@lms/shared";
import { Allow, LoggedIn, Public, Who, type Principal } from "../auth/access";
import { Database } from "../core/database";
import { AppError, parse } from "../core/errors";
import { featuresOff } from "./features";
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

  /** For the outside watcher: the worker runs a small job every minute. */
  @Public() @Get("health/worker")
  async healthWorker() {
    const [row] = await this.db.withoutSchool.$queryRaw<{ recent: boolean; failed: number }[]>`
      SELECT coalesce(max(completed_on) FILTER (WHERE name = 'holds' AND state = 'completed') > now() - interval '5 minutes', false) AS recent,
             (count(*) FILTER (WHERE state = 'failed' AND completed_on > now() - interval '1 day'))::int AS failed FROM pgboss.job`;
    if (!row?.recent) throw new AppError(503, "WORKER_DOWN", "The worker has not run for 5 minutes");
    return { ok: true, failedJobs: row.failed };
  }

  /** For the registration form. */
  @Public() @Get("schools/public")
  async publicSchool(@Query() query: unknown) {
    const { id: schoolId, name, ownDomain } = await this.schools.find(parse(SchoolLocator, query));
    const branches = await this.db.inSchool(schoolId, (tx) =>
      tx.branch.findMany({ where: { schoolId, status: "ACTIVE" }, select: { id: true, name: true, city: true }, orderBy: { name: "asc" } }));
    return PublicSchool.parse({ id: schoolId, name, branches, ownDomain });
  }

  @LoggedIn() @Get("me")
  async me(@Who() { schoolId, userId }: Principal) {
    return Me.parse(await this.db.inSchool(schoolId, async (tx) => ({
      ...(await tx.user.findFirst({
        where: { schoolId, id: userId },
        select: { id: true, name: true, email: true, role: true, school: { select: { id: true, name: true, status: true } } },
      })),
      off: [...(await featuresOff(tx, schoolId))],
    })));
  }

  @Allow("audit.view") @Get("audit-log")
  async audit(@Who() { schoolId }: Principal, @Query() query: unknown) {
    const { cursor, limit } = parse(PageQuery, query);
    const { rows, people } = await this.db.inSchool(schoolId, async (tx) => {
      const rows = await tx.auditLog.findMany({ where: { schoolId, ...(cursor ? { id: { lt: cursor } } : {}) }, orderBy: { id: "desc" }, take: limit + 1 });
      // The log keeps ids only. Names are looked up now, so a deleted person's name is not in it.
      return { rows, people: new Map((await tx.user.findMany({ where: { schoolId, id: { in: rows.flatMap((r) => r.actorId ?? []) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name])) };
    });
    const nameOf = (r: (typeof rows)[number]) => (r.actorType === "SYSTEM" ? "The system" : r.actorType === "PLATFORM_ADMIN" ? "Topsolves" : people.get(r.actorId ?? "") ?? "Unknown");
    const items = rows.slice(0, limit).map((r) => ({ ...r, at: r.createdAt.toISOString(), actor: nameOf(r) }));
    return AuditList.parse({ items, nextCursor: rows.length > limit ? items.at(-1)!.id : null });
  }
}
