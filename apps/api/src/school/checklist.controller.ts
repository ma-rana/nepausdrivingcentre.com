import { Body, Controller, Get, HttpCode, Inject, Param, Post } from "@nestjs/common";
import { assertTransition, branchToday, ChecklistChange, ChecklistView, IllegalTransitionError, Ok, OWNER_CHECKLIST, type ChecklistSide } from "@lms/shared";
import { Allow, Who, type Principal } from "../auth/access";
import { Database } from "../core/database";
import { AppError, notFound, parse } from "../core/errors";
import { writeAudit } from "../core/records";
import { actor, idFrom } from "../people/common";

@Controller("checklist")
export class ChecklistController {
  constructor(@Inject(Database) private readonly db: Database) {}

  @Allow("settings.change") @Get()
  async list(@Who() { schoolId }: Principal) {
    const { items, zone } = await this.db.inSchool(schoolId, async (tx) => ({
      items: await tx.checklistItem.findMany({ where: { schoolId }, orderBy: [{ side: "desc" }, { position: "asc" }] }),
      zone: (await tx.branch.findFirst({ where: { schoolId }, orderBy: { createdAt: "asc" } }))?.timeZone ?? "UTC", // the first branch's calendar
    }));
    return ChecklistView.parse({ items: items.map((i) => ({ ...i, plannedFor: i.plannedFor?.toISOString().slice(0, 10) ?? null, approvedOn: i.approvedAt ? branchToday(zone, i.approvedAt) : null })) });
  }

  @Allow("settings.change") @Post(":id/status") @HttpCode(200)
  async change(@Who() who: Principal, @Param("id") rawId: string, @Body() body: unknown) {
    const { status, note } = parse(ChecklistChange, body), id = idFrom(rawId), { schoolId } = who;
    await this.db.inSchool(schoolId, async (tx) => {
      const item = await tx.checklistItem.findFirst({ where: { schoolId, id } });
      if (!item) throw notFound();
      try {
        assertTransition(OWNER_CHECKLIST[item.side as ChecklistSide], item.status, status);
      } catch (e) {
        if (e instanceof IllegalTransitionError) throw new AppError(409, "ALREADY_CHANGED", "This was changed in the meantime. Please look again.");
        throw e;
      }
      const done = status === "DONE";
      // The old status is part of the question, so two owners cannot both answer.
      const { count } = await tx.checklistItem.updateMany({ where: { schoolId, id, status: item.status }, data: {
        status, schoolNote: note || (done ? item.schoolNote : null), ...(done ? { approvedAt: new Date(), approvedById: who.userId } : {}),
      } });
      if (count !== 1) throw new AppError(409, "ALREADY_CHANGED", "This was changed in the meantime. Please look again.");
      await writeAudit(tx, { schoolId, actor: actor(who), action: "checklist.changed", recordType: "checklist", recordId: id, before: { status: item.status }, after: { status } });
    });
    return Ok.parse({ ok: true });
  }
}
