import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from "@nestjs/common";
import { ActiveChange, Branch, BranchCreate, BranchInput, BranchList, branchToday, Created, daysBetween, LearnerRuleInput, LearnerRuleList, Ok, Overview, STATE_TIME_ZONES } from "@lms/shared";
import { Allow, Who, type Principal } from "../auth/access";
import { Database, type Tx } from "../core/database";
import { AppError, notFound, parse } from "../core/errors";
import { writeAudit } from "../core/records";
import { actor, changed, day, idFrom, requireRoom, toDate, usage } from "./common";
import { expiring } from "./expiry";
import { requireFeature } from "../school/features";

@Controller()
export class BranchesController {
  constructor(@Inject(Database) private readonly db: Database) {}

  @Allow("branches.manage") @Get("overview")
  async overview(@Who() { schoolId }: Principal) {
    return Overview.parse(await this.db.inSchool(schoolId, async (tx) => ({
      usage: await usage(tx, schoolId),
      waitingForApproval: await tx.student.count({ where: { schoolId, status: "PENDING" } }),
      lessonsWaiting: (await tx.booking.findMany({
        where: { schoolId, status: "HELD", holdReason: "APPROVAL" }, orderBy: { startsAt: "asc" }, take: 50, include: { branch: true, student: { include: { user: { select: { name: true } } } } },
      })).map((b) => ({ id: b.id, startsAt: b.startsAt.toISOString(), timeZone: b.branch.timeZone, student: b.student.user.name })),
      expiring: (await expiring(tx, schoolId)).map((e) => ({ ...e, days: daysBetween(branchToday(e.timeZone), e.expiresOn) })),
    })));
  }

  @Allow("branches.manage") @Get("branches")
  async list(@Who() { schoolId }: Principal) {
    return BranchList.parse({
      items: await this.db.inSchool(schoolId, (tx) => tx.branch.findMany({ where: { schoolId }, orderBy: [{ status: "asc" }, { name: "asc" }] })),
    });
  }

  @Allow("branches.manage") @Post("branches")
  async create(@Who() who: Principal, @Body() body: unknown) {
    const { copyFrom, ...input } = parse(BranchCreate, body);
    const { schoolId } = who;
    return Created.parse(await this.db.inSchool(schoolId, async (tx) => {
      await requireRoom(tx, schoolId, "BRANCHES");
      await this.second(tx, schoolId);
      const branch = await tx.branch.create({ data: { ...input, schoolId, timeZone: STATE_TIME_ZONES[input.state] } });
      if (copyFrom) {
        const source = await tx.branch.findFirst({ where: { schoolId, id: copyFrom } });
        if (!source) throw new AppError(400, "BRANCH_NOT_FOUND", "Choose a branch to copy");
        const settings = await tx.setting.findMany({ where: { schoolId, scope: copyFrom } });
        await tx.setting.createMany({ data: settings.map(({ name, value }) => ({ schoolId, scope: branch.id, name, value: value ?? {} })) });
        // Learner rules belong to a state, so they are copied only inside the same state.
        if (source.state === branch.state) {
          const rules = await tx.learnerRule.findMany({ where: { schoolId, branchId: copyFrom } });
          await tx.learnerRule.createMany({
            data: rules.map(({ effectiveFrom, requiredHours, nightHours, underAge, logBookWording }) =>
              ({ schoolId, branchId: branch.id, effectiveFrom, requiredHours, nightHours, underAge, logBookWording })),
          });
        }
      }
      await writeAudit(tx, { schoolId, actor: actor(who), action: "branch.created", recordType: "branch", recordId: branch.id, after: { state: input.state, copyFrom } });
      return branch;
    }));
  }

  @Allow("branches.manage") @Put("branches/:id")
  async update(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const id = idFrom(param), input = parse(BranchInput, body), { schoolId } = who;
    return Branch.parse(await this.db.inSchool(schoolId, async (tx) => {
      const before = await tx.branch.findFirst({ where: { schoolId, id } });
      if (!before) throw notFound();
      await writeAudit(tx, { schoolId, actor: actor(who), action: "branch.changed", recordType: "branch", recordId: id, after: { fields: changed(before, input) } });
      return tx.branch.update({ where: { schoolId_id: { schoolId, id } }, data: input });
    }));
  }

  @Allow("branches.manage") @Get("branches/:id/learner-rules")
  async rules(@Who() { schoolId }: Principal, @Param("id") param: string) {
    const branchId = idFrom(param);
    const items = await this.db.inSchool(schoolId, async (tx) => {
      if (!(await tx.branch.findFirst({ where: { schoolId, id: branchId } }))) throw notFound();
      return tx.learnerRule.findMany({ where: { schoolId, branchId }, orderBy: { effectiveFrom: "desc" } });
    });
    return LearnerRuleList.parse({ items: items.map((r) => ({ ...r, effectiveFrom: day(r.effectiveFrom) })) });
  }

  /** A rule that has started is never rewritten: add a new one with a later date. */
  @Allow("branches.manage") @Post("branches/:id/learner-rules")
  async addRule(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const branchId = idFrom(param), { effectiveFrom: from, ...rule } = parse(LearnerRuleInput, body), { schoolId } = who;
    const effectiveFrom = toDate(from);
    await this.db.inSchool(schoolId, async (tx) => {
      const branch = await tx.branch.findFirst({ where: { schoolId, id: branchId } });
      if (!branch) throw notFound();
      const added = await tx.learnerRule.createMany({ data: { ...rule, effectiveFrom, schoolId, branchId }, skipDuplicates: true });
      if (added.count === 0) {
        if (from <= branchToday(branch.timeZone)) throw new AppError(409, "RULE_STARTED", "A rule already starts on this date. Add one with a later date.");
        await tx.learnerRule.updateMany({ where: { schoolId, branchId, effectiveFrom }, data: rule });
      }
      await writeAudit(tx, { schoolId, actor: actor(who), action: "branch.learner_rule", recordType: "branch", recordId: branchId, after: { from, ...rule } });
    });
    return Ok.parse({ ok: true });
  }

  /** Closing hides a branch from new students and keeps its history. */
  @Allow("branches.manage") @Post("branches/:id/active") @HttpCode(200)
  async active(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const id = idFrom(param), { active } = parse(ActiveChange, body), { schoolId } = who;
    const status = active ? "ACTIVE" : "CLOSED";
    return Branch.parse(await this.db.inSchool(schoolId, async (tx) => {
      const before = await tx.branch.findFirst({ where: { schoolId, id } });
      if (!before) throw notFound();
      if (before.status === status) return before;
      if (active) {
        await requireRoom(tx, schoolId, "BRANCHES");
        await this.second(tx, schoolId);
      } else if (await tx.student.count({ where: { schoolId, branchId: id, status: { in: ["PENDING", "ACTIVE", "ON_HOLD"] } } })) {
        throw new AppError(409, "BRANCH_HAS_STUDENTS", "Move this branch's current students first");
      }
      await writeAudit(tx, { schoolId, actor: actor(who), action: "branch.status", recordType: "branch", recordId: id, before: { status: before.status }, after: { status } });
      return tx.branch.update({ where: { schoolId_id: { schoolId, id } }, data: { status } });
    }));
  }

  /** The first branch is always possible. */
  private async second(tx: Tx, schoolId: string) {
    if (await tx.branch.count({ where: { schoolId, status: "ACTIVE" } })) await requireFeature(tx, schoolId, "MULTI_BRANCH");
  }
}
