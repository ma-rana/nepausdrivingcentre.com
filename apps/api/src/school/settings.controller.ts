import { Body, Controller, Get, HttpCode, Inject, Post, Put, Query } from "@nestjs/common";
import { Created, MyPolicies, Ok, PolicyAccept, PolicyInput, PolicyList, SETTINGS, SettingsInput, SettingsQuery, SettingsView, type SettingName } from "@lms/shared";
import { Allow, LoggedIn, Who, type Principal } from "../auth/access";
import { Database, type Tx } from "../core/database";
import { AppError, notAllowed, parse } from "../core/errors";
import { writeAudit } from "../core/records";
import type { Prisma } from "../generated/prisma/client";
import { actor } from "../people/common";
import { currentPolicies } from "./policies";
import { requireFeature } from "./features";
import { savedSettings } from "./settings";

@Controller()
export class SettingsController {
  constructor(@Inject(Database) private readonly db: Database) {}

  @Allow("settings.change") @Get("settings")
  async settings(@Who() { schoolId }: Principal, @Query() query: unknown) {
    const scope = parse(SettingsQuery, query).branchId ?? "SCHOOL";
    return SettingsView.parse(await this.db.inSchool(schoolId, async (tx) => ({
      values: await savedSettings(tx, schoolId, scope),
      own: (await tx.setting.findMany({ where: { schoolId, scope, name: { in: Object.keys(SETTINGS) } } })).map((s) => s.name),
    })));
  }

  /** Lessons and purchases that exist keep the rules they were made with. */
  @Allow("settings.change") @Put("settings")
  async save(@Who() who: Principal, @Body() body: unknown) {
    const { branchId, values } = parse(SettingsInput, body), { schoolId } = who, scope = branchId ?? "SCHOOL";
    const names = Object.keys(values) as SettingName[];
    for (const name of names) {
      if (values[name] !== null && !SETTINGS[name].unwrap().safeParse(values[name]).success) throw new AppError(400, "INVALID_INPUT", "One of the values is too small or too big", { name });
    }
    await this.db.inSchool(schoolId, async (tx) => {
      if (branchId) await this.branch(tx, schoolId, branchId);
      const old = await tx.setting.findMany({ where: { schoolId, scope, name: { in: names } } });
      const before: Record<string, Prisma.InputJsonValue | null> = {}, after: typeof before = {};
      for (const name of names) {
        const was = (old.find((o) => o.name === name)?.value ?? null) as Prisma.InputJsonValue | null, value = values[name] ?? null;
        // The form sends every field. The starting value, never touched, is not a change.
        if (was === value || (!branchId && was === null && value === SETTINGS[name].parse(undefined))) continue;
        before[name] = was;
        after[name] = value;
        if (value === null) await tx.setting.deleteMany({ where: { schoolId, scope, name } });
        else await tx.setting.upsert({ where: { schoolId_scope_name: { schoolId, scope, name } }, create: { schoolId, scope, name, value }, update: { value } });
      }
      if (after.lateChoice === "CHARGE_FEE") await requireFeature(tx, schoolId, "LATE_FEE");
      if (after.approveBookings === true) await requireFeature(tx, schoolId, "BOOKING_APPROVAL");
      const now = await savedSettings(tx, schoolId, scope);
      if (now.lateChoice === "CHARGE_FEE" && !now.lateFeeCents) throw new AppError(400, "FEE_MISSING", "Write the late fee");
      if (now.lastReminderHours && now.firstReminderHours && now.lastReminderHours >= now.firstReminderHours) throw new AppError(400, "REMINDER_ORDER", "The first reminder must come before the last one");
      if (Object.keys(after).length) await writeAudit(tx, { schoolId, actor: actor(who), action: "settings.changed", recordType: branchId ? "branch" : "school", recordId: branchId ?? schoolId, before, after });
    });
    return Ok.parse({ ok: true });
  }

  // --- Policies: a published version is never edited ---

  @Allow("settings.change") @Get("policies")
  async policies(@Who() { schoolId }: Principal) {
    const rows = await this.db.inSchool(schoolId, (tx) => tx.policyDocument.findMany({
      where: { schoolId, publishedAt: { not: null } }, orderBy: [{ type: "asc" }, { version: "desc" }], take: 200, include: { _count: { select: { policyAcceptances: true } } },
    }));
    const seen = new Set<string>();
    return PolicyList.parse({ items: rows.map((p) => {
      const key = `${p.type}:${p.branchId}`, current = !seen.has(key);
      seen.add(key);
      return { ...p, publishedAt: p.publishedAt!.toISOString(), current, accepted: p._count.policyAcceptances };
    }) });
  }

  @Allow("settings.change") @Post("policies")
  async publish(@Who() who: Principal, @Body() body: unknown) {
    const input = parse(PolicyInput, body), { schoolId } = who;
    return Created.parse(await this.db.inSchool(schoolId, async (tx) => {
      if (input.branchId) await this.branch(tx, schoolId, input.branchId);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`policy:${schoolId}`}, 0))`;
      const last = await tx.policyDocument.findFirst({ where: { schoolId, type: input.type, branchId: input.branchId }, orderBy: { version: "desc" } });
      const policy = await tx.policyDocument.create({ data: { ...input, schoolId, version: (last?.version ?? 0) + 1, publishedAt: new Date() } });
      await writeAudit(tx, { schoolId, actor: actor(who), action: "policy.published", recordType: "policy", recordId: policy.id, after: { type: policy.type, version: policy.version, branchId: policy.branchId } });
      return policy;
    }));
  }

  /** What this student must accept before booking. */
  @LoggedIn() @Get("me/policies")
  async mine(@Who() who: Principal) {
    if (who.role !== "STUDENT") return MyPolicies.parse({ items: [] });
    return MyPolicies.parse({ items: await this.db.inSchool(who.schoolId, async (tx) =>
      (await currentPolicies(tx, who.schoolId, who.userId)).map((p) => ({ ...p, publishedAt: p.publishedAt!.toISOString() }))) });
  }

  @LoggedIn() @Post("me/policy-acceptances") @HttpCode(200)
  async accept(@Who() who: Principal, @Body() body: unknown) {
    const { ids } = parse(PolicyAccept, body), { schoolId, userId } = who;
    if (who.role !== "STUDENT") throw notAllowed();
    await this.db.inSchool(schoolId, async (tx) => {
      const current = await currentPolicies(tx, schoolId, userId);
      if (ids.some((id) => !current.some((p) => p.id === id))) throw new AppError(409, "POLICY_CHANGED", "There is a newer version. Please read it again.");
      await tx.policyAcceptance.createMany({ data: ids.map((policyId) => ({ schoolId, policyId, userId })), skipDuplicates: true });
    });
    return Ok.parse({ ok: true });
  }

  private async branch(tx: Tx, schoolId: string, id: string) {
    if (!(await tx.branch.findFirst({ where: { schoolId, id } }))) throw new AppError(400, "BRANCH_NOT_FOUND", "Choose a branch");
  }
}
