// Creates a real school and invites its owner by email:
//   npm run create-school -w @lms/api -- --name "..." --subdomain nadc --domain example.com --owner-name "..." --owner-email x@example.com
// The owner adds the branches, prices and people in the portal.
import { parseArgs } from "node:util";
import { PLANS, RESERVED_SUBDOMAINS, startingChecklist } from "@lms/shared";
import { NestFactory } from "@nestjs/core";
import { z } from "zod";
import { AppModule } from "../src/app.module";
import { Database } from "../src/core/database";
import { writeAudit } from "../src/core/records";
import { loadEnv } from "../src/env";
import { Jobs } from "../src/jobs/jobs";

const names = ["name", "subdomain", "domain", "owner-name", "owner-email", "plan", "invoice-prefix"] as const;
const { values } = parseArgs({ options: Object.fromEntries(names.map((n) => [n, { type: "string" as const }])) });
const o = z.object({
  name: z.string().min(2).max(100), subdomain: z.string().regex(/^[a-z0-9-]{2,30}$/).refine((s) => !RESERVED_SUBDOMAINS.has(s), "this name is reserved"),
  domain: z.string().regex(/^([a-z0-9-]+\.)+[a-z]{2,}$/).optional(), "owner-name": z.string().min(2).max(100), "owner-email": z.email().transform((e) => e.toLowerCase()),
  plan: z.enum(Object.keys(PLANS) as [keyof typeof PLANS]).default("SCHOOL"), "invoice-prefix": z.string().regex(/^[A-Z]{2,6}$/).default("INV"),
}).parse(values);

const app = await NestFactory.createApplicationContext(AppModule.with(loadEnv()), { logger: ["error"] });
const db = app.get(Database), jobs = app.get(Jobs);
await db.platform.plan.createMany({ data: { code: o.plan, ...PLANS[o.plan] }, skipDuplicates: true });
const plan = await db.platform.plan.findUniqueOrThrow({ where: { code: o.plan } });
const { id: schoolId } = await db.platform.school.create({
  data: { name: o.name, subdomain: o.subdomain, ownDomain: o.domain ?? null, planId: plan.id, invoicePrefix: o["invoice-prefix"] }, select: { id: true },
});
await db.inSchool(schoolId, async (tx) => {
  const owner = await tx.user.create({ data: { schoolId, role: "OWNER", name: o["owner-name"], email: o["owner-email"], passwordHash: "!" } });
  await tx.checklistItem.createMany({ data: startingChecklist(schoolId) });
  await writeAudit(tx, { schoolId, actor: { type: "SYSTEM" }, action: "school.created", recordType: "school", recordId: schoolId, after: { plan: o.plan } });
  await jobs.sendEmail(tx, { schoolId, userId: owner.id, template: "INVITE" });
});
await app.close();
console.log(`School id (for the app's settings file): ${schoolId}\nThe worker now sends the owner an invitation.`);
