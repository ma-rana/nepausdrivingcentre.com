// Adds an admin to a school's security portal, or gives an existing one a new password and a new two-step set-up:
//   npm run admin -w @lms/api -- --email x@example.com --subdomain nadc          (add or reset)
//   npm run admin -w @lms/api -- --email x@example.com --subdomain nadc --remove (this admin can no longer log in)
//   npm run admin -w @lms/api -- --email x@example.com --subdomain nadc --topsolves   (Topsolves itself: the service portal, every school)
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { NestFactory } from "@nestjs/core";
import { z } from "zod";
import { AppModule } from "../src/app.module";
import { hashPassword } from "../src/auth/secrets";
import { Database } from "../src/core/database";
import { writeAudit } from "../src/core/records";
import { loadEnv } from "../src/env";

const { values } = parseArgs({ options: { email: { type: "string" }, subdomain: { type: "string" }, remove: { type: "boolean", default: false }, topsolves: { type: "boolean", default: false } } });
const o = z.object({ email: z.email().transform((e) => e.toLowerCase()), subdomain: z.string().min(2), remove: z.boolean(), topsolves: z.boolean() }).parse(values);
const app = await NestFactory.createApplicationContext(AppModule.with(loadEnv()), { logger: ["error"] }), { platform } = app.get(Database);
const { id: schoolId } = await platform.school.findUniqueOrThrow({ where: { subdomain: o.subdomain }, select: { id: true } });
const password = randomBytes(18).toString("base64url"), passwordHash = await hashPassword(password);
await platform.$transaction(async (tx) => {
  // The table allows no deleting, so an admin without this school is locked instead.
  const admin = o.remove
    ? await tx.platformAdmin.update({ where: { email: o.email }, data: { status: "DISABLED" } })
    : await tx.platformAdmin.upsert({ where: { email: o.email }, create: { email: o.email, passwordHash, isTopSolves: o.topsolves }, update: { passwordHash, isTopSolves: o.topsolves, totpSecretEnc: null, status: "ACTIVE" } });
  if (!o.remove && !o.topsolves) await tx.adminSchool.createMany({ data: { schoolId, adminId: admin.id }, skipDuplicates: true });
  await writeAudit(tx, { schoolId, actor: { type: "SYSTEM" }, action: o.remove ? "admin.removed" : "admin.added", recordType: "platform_admin", recordId: admin.id, after: { topsolves: admin.isTopSolves } });
});
await app.close();
console.log(o.remove ? "This admin can no longer log in." : `Password (shown once, keep it in a password manager): ${password}\nTwo-step login is set up at the first login.`);
