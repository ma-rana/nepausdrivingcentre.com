// Two invented schools for development. Refuses to run anywhere but this computer.
import { startingChecklist } from "@lms/shared";
import { loadEnv } from "../src/env";
import { Database } from "../src/core/database";
import { hashPassword } from "../src/auth/secrets";
import { seedLessons, seedSchool } from "../test/seed";

const env = loadEnv();
if (env.NODE_ENV === "production" || !["127.0.0.1", "localhost"].includes(new URL(env.DATABASE_URL).hostname)) {
  throw new Error("Test data is only for a local database");
}
const db = new Database(env);
const PASSWORD = "local-test-password";
const passwordHash = await hashPassword(PASSWORD);
for (const [subdomain, name, ownDomain] of [
  ["nadc", "Nepaus Driving Centre", "nepaus.localhost"],
  ["demo", "Demo Driving School", "demo.localhost"],
] as const) {
  if (await db.platform.school.findUnique({ where: { subdomain }, select: { id: true } })) continue;
  const school = await seedSchool(db, { subdomain, name, ownDomain, emailDomain: `${subdomain}.example`, passwordHash });
  await seedLessons(db, school);
  await db.platform.checklistItem.createMany({ data: startingChecklist(school.schoolId) });
}
await db.onModuleDestroy();
console.log(`Test schools:
  http://portal.nepaus.localhost:${env.WEB_PORT}   owner@nadc.example
  http://portal.demo.localhost:${env.WEB_PORT}     owner@demo.example
  http://nadc.${env.PLATFORM_DOMAIN}:${env.WEB_PORT}   the same portal, at the Top Solves address
  Password for every test account: ${PASSWORD}`);
