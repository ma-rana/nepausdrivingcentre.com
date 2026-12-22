// Creates or updates the job queue's tables. Run after `prisma migrate deploy`, with the owner's login.
import pg from "pg";
import { PgBoss } from "pg-boss";
import { QUEUES } from "../src/jobs/jobs";

const connectionString = process.env.MIGRATE_DATABASE_URL;
if (!connectionString) throw new Error("MIGRATE_DATABASE_URL is missing");

const boss = new PgBoss({ connectionString, schedule: false });
await boss.start();
for (const [name, options] of Object.entries(QUEUES)) {
  if (await boss.getQueue(name)) await boss.updateQueue(name, options);
  else await boss.createQueue(name, options);
}
await boss.stop({ graceful: false });

const client = new pg.Client({ connectionString });
await client.connect();
await client.query(`
  GRANT USAGE ON SCHEMA pgboss TO lms_app;
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA pgboss TO lms_app;
  GRANT USAGE ON ALL SEQUENCES IN SCHEMA pgboss TO lms_app;
  GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pgboss TO lms_app;`);
await client.end();
console.log("Job queue is ready");
