import { Body, Controller, Get, HttpCode, Inject, Ip, Param, Post, Put, Query } from "@nestjs/common";
import {
  addDays, AnnouncementInput, AnnouncementList, branchToday, Dashboard, ExportFile, ExportQuery, MuteInput, MuteView, Ok, Report, ReportQuery, SchoolLocator, Sent, SiteInfo, SupportAccessEnd, SupportAccessInput, SupportView, WebsiteBranch, WebsiteTeam, WebsiteView,
} from "@lms/shared";
import { Allow, LoggedIn, Public, Who, type Principal } from "../auth/access";
import { Database, type Tx } from "../core/database";
import { AppError, notFound, parse } from "../core/errors";
import { RateLimit } from "../core/rate-limit";
import { writeAudit, writeSecurityEvent } from "../core/records";
import { Jobs } from "../jobs/jobs";
import { actor, idFrom } from "../people/common";
import { tell } from "../people/tell";
import { Reports } from "./reports";
import { Schools } from "./schools";

const TEAM = "websiteTeam", MUTE = "muteAnnouncements", mine = (userId: string) => `USER:${userId}`;
/** A switch that Top Solves turned off hides the feature and keeps its data. Without a row it is on. */
export async function requireFeature(tx: Tx, schoolId: string, name: "ANNOUNCEMENTS" | "DATA_EXPORT"): Promise<void> {
  const row = await tx.schoolFeature.findFirst({ where: { schoolId, name } });
  if (row && (!row.enabled || (row.endsAt && row.endsAt <= new Date()))) throw new AppError(403, "FEATURE_OFF", "This is not part of the school's plan");
}
const hoursOf = (json: unknown) => WebsiteBranch.shape.hours.safeParse(json).data ?? [];

@Controller()
export class OfficeController {
  constructor(
    @Inject(Database) private readonly db: Database, @Inject(Reports) private readonly reports: Reports, @Inject(Jobs) private readonly jobs: Jobs, @Inject(RateLimit) private readonly limits: RateLimit, @Inject(Schools) private readonly schools: Schools,
  ) {}

  // --- Dashboard, reports and exports ---

  @Allow("revenue.view") @Get("dashboard")
  async dashboard(@Who() { schoolId }: Principal) {
    return Dashboard.parse(await this.db.inSchool(schoolId, async (tx) => {
      const branches = await tx.branch.findMany({ where: { schoolId } }), zone = branches[0]?.timeZone ?? "Australia/Perth", day = branchToday(zone), from = `${day.slice(0, 7)}-01`;
      // Yesterday to tomorrow, and then each lesson by the calendar of its own branch.
      const near = await this.reports.lessons(tx, schoolId, { from: addDays(day, -1), to: addDays(day, 1) }), month = await this.reports.lessons(tx, schoolId, { from, to: day }), money = await this.reports.money(tx, schoolId, { from, to: day });
      const count = (status: string) => month.filter((b) => b.status === status).length;
      const added = await tx.student.findMany({ where: { schoolId, createdAt: { gte: new Date(Date.parse(from) - 86_400_000) } }, include: { branch: true } });
      return {
        today: near.filter((b) => b.status !== "CANCELLED" && branchToday(b.branch.timeZone, b.startsAt) === branchToday(b.branch.timeZone))
          .map((b) => ({ id: b.id, startsAt: b.startsAt.toISOString(), timeZone: b.branch.timeZone, student: b.student.user.name, instructor: b.instructor.user.name, status: b.status })),
        month: { newStudents: added.filter((s) => branchToday(s.branch.timeZone, s.createdAt) >= from).length, revenueCents: money.reduce((sum, m) => sum + m.cents, 0), completed: count("COMPLETED"), cancelled: count("CANCELLED"), noShows: count("NO_SHOW") },
      };
    }));
  }
  @Allow("revenue.view") @Get("reports")
  async report(@Who() { schoolId }: Principal, @Query() query: unknown) {
    const span = parse(ReportQuery, query);
    return Report.parse(await this.db.inSchool(schoolId, (tx) => this.reports.report(tx, schoolId, span)));
  }
  /** POST, because it leaves a trace: who took which data out, and how much. */
  @Allow("revenue.view") @Post("exports") @HttpCode(200)
  async export(@Who() who: Principal, @Body() body: unknown, @Ip() ip: string) {
    const { what, ...span } = parse(ExportQuery, body), { schoolId, userId } = who;
    return ExportFile.parse(await this.db.inSchool(schoolId, async (tx) => {
      await requireFeature(tx, schoolId, "DATA_EXPORT");
      const rows = await this.reports.rows(tx, schoolId, what, span), detail = { what, rows: rows.length - 1 };
      await writeSecurityEvent(tx, { schoolId, type: "EXPORT", success: true, accountId: userId, ip, detail });
      await writeAudit(tx, { schoolId, actor: actor(who), action: "data.exported", recordType: "export", after: detail });
      return { name: `${what.toLowerCase().replace("_", "-")}-${span.from}-${span.to}.csv`, csv: this.reports.csv(rows) };
    }));
  }

  // --- Announcements ---

  @Allow("settings.change") @Get("announcements")
  async announcements(@Who() { schoolId }: Principal) {
    const rows = await this.db.inSchool(schoolId, (tx) => tx.notification.groupBy({ by: ["onceKey", "title", "body"], where: { schoolId, type: "ANNOUNCEMENT" }, _count: true, _min: { createdAt: true }, orderBy: { _min: { createdAt: "desc" } }, take: 50 }));
    return AnnouncementList.parse({ items: rows.map((r) => ({ id: r.onceKey, title: r.title, body: r.body, at: r._min.createdAt!.toISOString(), people: r._count })) });
  }
  @Allow("settings.change") @Post("announcements") @HttpCode(200)
  async announce(@Who() who: Principal, @Body() body: unknown) {
    const { id, branchId, title, body: text } = parse(AnnouncementInput, body), { schoolId } = who, onceKey = `announcement:${id}`;
    await this.limits.hit("announce", schoolId);
    return Sent.parse(await this.db.inSchool(schoolId, async (tx) => {
      await requireFeature(tx, schoolId, "ANNOUNCEMENTS");
      if (branchId && !(await tx.branch.findFirst({ where: { schoolId, id: branchId } }))) throw new AppError(400, "BRANCH_NOT_FOUND", "Choose a branch");
      const already = await tx.notification.count({ where: { schoolId, onceKey } });
      if (already) return { people: already };
      const students = await tx.student.findMany({ where: { schoolId, branchId: branchId ?? undefined, status: { in: ["PENDING", "ACTIVE", "ON_HOLD"] }, user: { status: "ACTIVE" } }, select: { userId: true } });
      const muted = new Set((await tx.setting.findMany({ where: { schoolId, name: MUTE, value: { equals: true } }, select: { scope: true } })).map((s) => s.scope)), people = students.map((s) => s.userId).filter((u) => !muted.has(mine(u)));
      await tell(tx, this.jobs, schoolId, people, { type: "ANNOUNCEMENT", onceKey, title, body: text });
      await writeAudit(tx, { schoolId, actor: actor(who), action: "announcement.sent", recordType: "announcement", recordId: id, after: { title, people: people.length } });
      return { people: people.length };
    }));
  }
  /** A student may turn announcements off, but never messages about their own lessons. */
  @LoggedIn() @Get("me/messages")
  async muted(@Who() { schoolId, userId }: Principal) {
    const row = await this.db.inSchool(schoolId, (tx) => tx.setting.findFirst({ where: { schoolId, scope: mine(userId), name: MUTE } }));
    return MuteView.parse({ announcements: row?.value !== true });
  }
  @LoggedIn() @Put("me/messages")
  async mute(@Who() { schoolId, userId }: Principal, @Body() body: unknown) {
    const value = !parse(MuteInput, body).announcements, key = { schoolId, scope: mine(userId), name: MUTE };
    await this.db.inSchool(schoolId, (tx) => tx.setting.upsert({ where: { schoolId_scope_name: key }, create: { ...key, value }, update: { value } }));
    return Ok.parse({ ok: true });
  }

  // --- Website information ---

  private async team(tx: Tx, schoolId: string): Promise<string[]> {
    const row = await tx.setting.findFirst({ where: { schoolId, scope: "SCHOOL", name: TEAM } });
    return WebsiteTeam.shape.instructorIds.safeParse(row?.value).data ?? [];
  }
  @Allow("settings.change") @Get("website")
  async website(@Who() { schoolId }: Principal) {
    return WebsiteView.parse(await this.db.inSchool(schoolId, async (tx) => {
      const visible = await this.team(tx, schoolId), school = await tx.school.findUniqueOrThrow({ where: { id: schoolId } });
      const people = await tx.instructor.findMany({ where: { schoolId, user: { status: "ACTIVE" } }, include: { user: { select: { name: true } } }, orderBy: { id: "asc" } });
      return {
        portal: this.schools.portalUrl(school, ""), ownDomain: school.ownDomain, team: people.map((i) => ({ id: i.id, name: i.user.name, visible: visible.includes(i.id) })),
        branches: (await tx.branch.findMany({ where: { schoolId, status: "ACTIVE" }, orderBy: { name: "asc" } })).map((b) => ({ id: b.id, name: b.name, hours: hoursOf(b.openingHours), areas: b.areas })),
      };
    }));
  }
  @Allow("settings.change") @Put("branches/:id/website")
  async saveWebsite(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const { hours, areas } = parse(WebsiteBranch, body), { schoolId } = who, id = idFrom(param);
    await this.db.inSchool(schoolId, async (tx) => {
      const { count } = await tx.branch.updateMany({ where: { schoolId, id }, data: { openingHours: hours, areas } });
      if (!count) throw notFound();
      await writeAudit(tx, { schoolId, actor: actor(who), action: "website.changed", recordType: "branch", recordId: id, after: { days: hours.length, areas: areas.length } });
    });
    return Ok.parse({ ok: true });
  }
  @Allow("settings.change") @Put("website/team")
  async saveTeam(@Who() who: Principal, @Body() body: unknown) {
    const { instructorIds } = parse(WebsiteTeam, body), { schoolId } = who, key = { schoolId, scope: "SCHOOL", name: TEAM };
    await this.db.inSchool(schoolId, async (tx) => {
      if ((await tx.instructor.count({ where: { schoolId, id: { in: instructorIds } } })) !== new Set(instructorIds).size) throw new AppError(400, "INSTRUCTOR_NOT_FOUND", "Choose the instructors again");
      await tx.setting.upsert({ where: { schoolId_scope_name: key }, create: { ...key, value: instructorIds }, update: { value: instructorIds } });
      await writeAudit(tx, { schoolId, actor: actor(who), action: "website.team", recordType: "school", recordId: schoolId, after: { visible: instructorIds.length } });
    });
    return Ok.parse({ ok: true });
  }
  /** For the public website. `SiteInfo` lists every field that may leave. */
  @Public() @Get("schools/site")
  async site(@Query() query: unknown) {
    const { id: schoolId, name } = await this.schools.find(parse(SchoolLocator, query));
    return SiteInfo.parse(await this.db.inSchool(schoolId, async (tx) => {
      const visible = await this.team(tx, schoolId), now = new Date();
      const branches = await tx.branch.findMany({ where: { schoolId, status: "ACTIVE" }, orderBy: { name: "asc" }, include: { products: { where: { visible: true, OR: [{ availableFrom: null }, { availableFrom: { lte: now } }] }, orderBy: [{ type: "asc" }, { position: "asc" }, { id: "asc" }] } } });
      const people = await tx.instructor.findMany({ where: { schoolId, id: { in: visible }, user: { status: "ACTIVE" } }, include: { user: { select: { name: true } }, branch: true }, orderBy: { id: "asc" } });
      const policies = await tx.policyDocument.findMany({ where: { schoolId, publishedAt: { not: null } }, include: { branch: true }, orderBy: { version: "desc" } }), seen = new Set<string>();
      return {
        name, branches: branches.map((b) => ({ ...b, hours: hoursOf(b.openingHours) })), team: people.map((i) => ({ name: i.user.name, branch: i.branch.name, bio: i.bio, languages: i.languages })),
        policies: policies.filter((p) => { const k = `${p.type}:${p.branchId}`; return !seen.has(k) && seen.add(k); }).map((p) => ({ type: p.type, branch: p.branch?.name ?? null, body: p.body, publishedAt: p.publishedAt!.toISOString() })),
      };
    }));
  }

  // --- Help from an admin ---

  @Allow("settings.change") @Get("support")
  async support(@Who() { schoolId }: Principal) {
    const admins = await this.db.platform.platformAdmin.findMany({ where: { status: "ACTIVE", adminSchools: { some: { schoolId } } }, select: { id: true, email: true } });
    const access = await this.db.platform.supportAccess.findMany({ where: { schoolId, endsAt: { gt: new Date() } }, orderBy: { endsAt: "asc" } });
    return SupportView.parse({ admins, access: access.map((s) => ({ ...s, endsAt: s.endsAt.toISOString() })) });
  }
  @Allow("settings.change") @Post("support") @HttpCode(200)
  async allow(@Who() who: Principal, @Body() body: unknown) {
    const { adminId, hours, reason } = parse(SupportAccessInput, body), { schoolId } = who;
    await this.db.platform.$transaction(async (tx) => {
      if (!(await tx.adminSchool.findFirst({ where: { schoolId, adminId, admin: { status: "ACTIVE" } } }))) throw new AppError(400, "ADMIN_NOT_FOUND", "Choose an admin of this school");
      const row = await tx.supportAccess.create({ data: { schoolId, adminId, allowedById: who.userId, reason, endsAt: new Date(Date.now() + hours * 3_600_000) } });
      await writeAudit(tx, { schoolId, actor: actor(who), action: "support.allowed", recordType: "support_access", recordId: row.id, after: { adminId, hours }, reason });
    });
    return Ok.parse({ ok: true });
  }
  @Allow("settings.change") @Post("support/end") @HttpCode(200)
  async endSupport(@Who() who: Principal, @Body() body: unknown) {
    const { id } = parse(SupportAccessEnd, body), { schoolId } = who;
    await this.db.platform.$transaction(async (tx) => {
      const { count } = await tx.supportAccess.updateMany({ where: { schoolId, id, endsAt: { gt: new Date() } }, data: { endsAt: new Date() } });
      if (!count) throw notFound();
      await writeAudit(tx, { schoolId, actor: actor(who), action: "support.ended", recordType: "support_access", recordId: id });
    });
    return Ok.parse({ ok: true });
  }
}
