// Runs once before the API tests. Each test then makes its own schools, so files can run side by side.
import { existsSync } from "node:fs";
import pg from "pg";

export default async function setup() {
  const file = new URL("../../../.env", import.meta.url);
  if (existsSync(file)) process.loadEnvFile(file);
  if (!process.env.MIGRATE_DATABASE_URL) throw new Error("Run `npm run setup` first");
  const url = new URL(process.env.MIGRATE_DATABASE_URL);
  url.pathname = "/lms_test"; // never the development or live database
  const admin = new pg.Client({ connectionString: url.href });
  await admin.connect();
  await admin.query("TRUNCATE schools, plans, platform_admins, webhook_events, rate_limits CASCADE");
  await admin.query("DELETE FROM pgboss.job");
  await admin.end();
}
