// Top Solves updates a school's checklist, until the Top Solves portal exists:
//   npm run checklist -w @lms/api -- nadc                                       shows the list with numbers
//   npm run checklist -w @lms/api -- nadc 3 READY_TO_CHECK --planned 2027-02-01 changes number 3
import { parseArgs } from "node:util";
import { assertTransition, CHECKLIST_STATUSES, startingChecklist, TOP_SOLVES_CHECKLIST, type ChecklistSide } from "@lms/shared";
import { z } from "zod";
import { Database } from "../src/core/database";
import { writeAudit } from "../src/core/records";
import { loadEnv } from "../src/env";

const { positionals, values } = parseArgs({ allowPositionals: true, options: { planned: { type: "string" } } });
const [subdomain, number, status] = z.tuple([z.string(), z.coerce.number().int().positive().optional(), z.enum(CHECKLIST_STATUSES).optional()]).parse([positionals[0], positionals[1], positionals[2]]);
const planned = z.iso.date().optional().parse(values.planned);
const db = new Database(loadEnv());
try {
  const { id: schoolId } = await db.platform.school.findUniqueOrThrow({ where: { subdomain }, select: { id: true } });
  const find = () => db.platform.checklistItem.findMany({ where: { schoolId }, orderBy: [{ side: "desc" }, { position: "asc" }] });
  if ((await find()).length === 0) await db.platform.checklistItem.createMany({ data: startingChecklist(schoolId) }); // schools made before the checklist
  if (number) {
    const item = (await find())[number - 1];
    if (!item) throw new Error("No such number");
    if (status) assertTransition(TOP_SOLVES_CHECKLIST[item.side as ChecklistSide], item.status, status);
    await db.platform.$transaction(async (tx) => {
      const { count } = await tx.checklistItem.updateMany({ where: { id: item.id, schoolId, status: item.status }, data: {
        ...(status ? { status, ...(status === "DONE" ? { approvedAt: new Date() } : {}) } : {}), ...(planned ? { plannedFor: new Date(planned) } : {}),
      } });
      if (count !== 1) throw new Error("The school changed this at the same moment. Look again.");
      await writeAudit(tx, { schoolId, actor: { type: "SYSTEM" }, action: "checklist.changed", recordType: "checklist", recordId: item.id, before: { status: item.status }, after: { status: status ?? item.status, ...(planned ? { planned } : {}) } });
    });
  }
  for (const [n, i] of (await find()).entries()) console.log(`${String(n + 1).padStart(2)}  ${i.status.padEnd(15)} ${i.side.padEnd(11)} ${i.title}${i.plannedFor ? ` (${i.plannedFor.toISOString().slice(0, 10)})` : ""}${i.schoolNote ? `\n      School: ${i.schoolNote}` : ""}`);
} finally {
  await db.onModuleDestroy();
}
