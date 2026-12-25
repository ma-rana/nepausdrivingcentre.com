// Connects a school's own domain: npm run school-domain -w @lms/api -- <subdomain> <domain>
// From then on, links in emails open portal.<domain>. Do the DNS, the certificate and Nginx first (ops/nginx.school.conf).
import { z } from "zod";
import { Database } from "../src/core/database";
import { writeAudit } from "../src/core/records";
import { loadEnv } from "../src/env";

const env = loadEnv();
const [subdomain, ownDomain] = z.tuple([z.string(), z.string().toLowerCase().regex(/^(?!portal\.|admin\.|www\.)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/, "Give the domain alone, such as example.com")]).parse(process.argv.slice(2));
if (ownDomain === env.PLATFORM_DOMAIN || ownDomain.endsWith(`.${env.PLATFORM_DOMAIN}`)) throw new Error("This is a Topsolves address, not the school's own domain");
const db = new Database(env);
try {
  await db.platform.$transaction(async (tx) => {
    const school = await tx.school.findUniqueOrThrow({ where: { subdomain }, select: { id: true, ownDomain: true } });
    if (school.ownDomain === ownDomain) return;
    await tx.school.update({ where: { id: school.id }, data: { ownDomain }, select: { id: true } }); // unique in the database
    await writeAudit(tx, { schoolId: school.id, actor: { type: "SYSTEM" }, action: "school.domain", recordType: "school", recordId: school.id, before: { ownDomain: school.ownDomain }, after: { ownDomain } });
  });
  console.log(`Connected. Owners log in at https://portal.${ownDomain}, admins at https://admin.${ownDomain}`);
} finally {
  await db.onModuleDestroy();
}
