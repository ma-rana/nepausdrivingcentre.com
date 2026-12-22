// Prepares this computer: .env, local PostgreSQL, logins, tables, job queue, two test schools.
// Safe to run again. For development and CI only: a live server follows docs/OPERATIONS.md.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { PORT, start, SUPERUSER_URL } from "./local-db.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (process.env.NODE_ENV === "production") throw new Error("setup is not for a live server");

const envFile = join(root, ".env");
if (!existsSync(envFile)) {
  const text = readFileSync(join(root, ".env.example"), "utf8")
    .replaceAll("127.0.0.1:5432", `127.0.0.1:${PORT}`)
    .replace(/CHANGE_ME/g, () => randomBytes(32).toString("hex"));
  writeFileSync(envFile, text, { mode: 0o600 });
  console.log("Created .env with new random secrets");
}
process.loadEnvFile(envFile);
start();

const client = new pg.Client({ connectionString: SUPERUSER_URL });
await client.connect();
const id = (s) => pg.escapeIdentifier(s);
const logins = ["MIGRATE_DATABASE_URL", "DATABASE_URL", "PLATFORM_DATABASE_URL"].map((k) => new URL(process.env[k]));
for (const { username, password } of logins) {
  const { rowCount } = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [username]);
  await client.query(
    `${rowCount ? "ALTER" : "CREATE"} ROLE ${id(username)} LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD ${pg.escapeLiteral(password)}`,
  );
}
const owner = logins[0].username;
await client.query(`ALTER ROLE ${id(owner)} CREATEDB`); // `prisma migrate dev` needs a temporary database
const databases = [logins[0].pathname.slice(1), "lms_test"];
for (const name of databases) {
  const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  if (!rowCount) await client.query(`CREATE DATABASE ${id(name)} OWNER ${id(owner)}`);
}
// Test data is thrown away, so tests need not wait for the disk.
await client.query("ALTER DATABASE lms_test SET synchronous_commit = off");
await client.end();

const run = (script, args, env = {}) =>
  execFileSync(process.execPath, [script, ...args], { cwd: join(root, "apps/api"), stdio: "inherit", env: { ...process.env, ...env } });
const prisma = join(root, "node_modules/prisma/build/index.js");
const tsx = join(root, "node_modules/tsx/dist/cli.mjs");

run(prisma, ["generate"]);
for (const name of databases) {
  const at = (key) => { const u = new URL(process.env[key]); u.pathname = `/${name}`; return u.href; };
  const env = {
    MIGRATE_DATABASE_URL: at("MIGRATE_DATABASE_URL"),
    DATABASE_URL: at("DATABASE_URL"),
    PLATFORM_DATABASE_URL: at("PLATFORM_DATABASE_URL"),
  };
  // CLAUDE.md: `migrate deploy` is for CI and servers. The development database uses `migrate dev`,
  // which needs a real terminal and asks before it changes anything unexpected.
  const deploy = process.env.CI || name === "lms_test";
  run(prisma, ["migrate", deploy ? "deploy" : "dev"], env);
  run(tsx, ["scripts/prepare-jobs.ts"], env);
}
run(tsx, ["scripts/seed-dev.ts"]);
console.log("\nReady. Start with: npm run dev");
