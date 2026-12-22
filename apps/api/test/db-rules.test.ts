// Proves the database itself protects the school. Runs real PostgreSQL in memory (PGlite), so it needs
// no server and takes a few seconds. Reads the real migrations, so a forgotten rule fails here.
// (True two-connection races are tested against Docker PostgreSQL: see docs/TESTING.md.)
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

const db = new PGlite({ extensions: { btree_gist } });
const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, "0")}`;
const A = id(1), B = id(2);

async function as(role: "lms_app" | "lms_platform", school: string | null, sql: string) {
  return db.transaction(async (tx) => {
    await tx.exec(`SET LOCAL ROLE ${role}`);
    await tx.query("SELECT set_config('app.school_id', $1, true)", [school ?? ""]);
    return tx.query<Record<string, unknown>>(sql);
  });
}

/** One school with a branch, one instructor with a car, and two students. Ids start at `n`. */
const seedSchool = (school: string, n: number, sub: string) => `
  INSERT INTO schools (id, name, subdomain, plan_id) VALUES ('${school}', '${sub}', '${sub}', '${id(9)}');
  INSERT INTO branches (id, school_id, name, city, state, time_zone)
    VALUES ('${id(n)}', '${school}', 'Perth', 'Perth', 'WA', 'Australia/Perth');
  INSERT INTO users (id, school_id, email, password_hash, role, name) VALUES
    ('${id(n + 1)}', '${school}', 'i@example.com', 'x', 'INSTRUCTOR', 'I'),
    ('${id(n + 2)}', '${school}', 's1@example.com', 'x', 'STUDENT', 'S1'),
    ('${id(n + 3)}', '${school}', 's2@example.com', 'x', 'STUDENT', 'S2');
  INSERT INTO instructors (id, school_id, user_id, branch_id, licence_number, licence_expires_on)
    VALUES ('${id(n + 4)}', '${school}', '${id(n + 1)}', '${id(n)}', 'L1', '2030-01-01');
  INSERT INTO resources (id, school_id, instructor_id, name, registration, transmission)
    VALUES ('${id(n + 5)}', '${school}', '${id(n + 4)}', 'Car', 'ABC', 'AUTOMATIC');
  INSERT INTO students (id, school_id, user_id, branch_id, transmission) VALUES
    ('${id(n + 6)}', '${school}', '${id(n + 2)}', '${id(n)}', 'AUTOMATIC'),
    ('${id(n + 7)}', '${school}', '${id(n + 3)}', '${id(n)}', 'AUTOMATIC');`;

/** A 60-minute lesson with a 15-minute travel gap on each side, `offset` minutes after 01:00 UTC. */
const booking = (bookingId: number, o: { student?: number; offset?: number; status?: string; school?: string; n?: number } = {}) => {
  const { student = 6, offset = 0, status = "CONFIRMED", school = A, n = 100 } = o;
  const at = (m: number) => new Date(Date.UTC(2027, 2, 10, 1, offset + m)).toISOString();
  const held = status === "HELD";
  return `INSERT INTO bookings (id, school_id, student_id, branch_id, instructor_id, resource_id, starts_at, ends_at,
      blocked_from, blocked_to, minutes, status, hold_reason, held_until, policy)
    VALUES ('${id(bookingId)}', '${school}', '${id(n + student)}', '${id(n)}', '${id(n + 4)}', '${id(n + 5)}',
      '${at(0)}', '${at(60)}', '${at(-15)}', '${at(75)}', 60, '${status}',
      ${held ? `'PAYMENT', '${at(-600)}'` : "NULL, NULL"}, '{}')`;
};

beforeAll(async () => {
  const dir = join(import.meta.dirname, "../prisma/migrations");
  for (const name of readdirSync(dir).sort()) {
    const file = join(dir, name, "migration.sql");
    if (existsSync(file)) await db.exec(readFileSync(file, "utf8"));
  }
}, 60_000);

beforeEach(async () => {
  // Append-only triggers are row-level, so TRUNCATE still works for the test's superuser.
  await db.exec(`TRUNCATE schools, plans, platform_admins, webhook_events CASCADE;
    INSERT INTO plans (id, code, name, monthly_cents, max_instructors, max_active_students, max_branches)
      VALUES ('${id(9)}', 'SCHOOL', 'School', 6900, 5, 150, 3);
    ${seedSchool(A, 100, "a")} ${seedSchool(B, 200, "b")}`);
});

describe("schools are kept apart", () => {
  it("every school table is protected", async () => {
    const { rows } = await db.query(`
      SELECT c.table_name FROM information_schema.columns c JOIN pg_class k ON k.oid = c.table_name::regclass
      WHERE c.table_schema = 'public' AND c.column_name = 'school_id'
        AND NOT (k.relrowsecurity AND k.relforcerowsecurity AND EXISTS (
          SELECT FROM pg_policies p WHERE p.tablename = c.table_name AND p.policyname = 'one_school'))`);
    expect(rows).toEqual([]);
  });
  it("a query without any filter returns only the current school", async () => {
    const { rows } = await as("lms_app", A, "SELECT DISTINCT school_id FROM students");
    expect(rows).toEqual([{ school_id: A }]);
    expect((await as("lms_app", null, "SELECT * FROM students")).rows).toEqual([]);
    expect((await as("lms_app", A, "SELECT id FROM schools")).rows).toEqual([{ id: A }]);
  });
  it("cannot write into, change or delete another school's rows", async () => {
    await expect(as("lms_app", A, booking(900, { school: B, n: 200 }))).rejects.toThrow(/row-level security/);
    expect((await as("lms_app", A, `UPDATE students SET status = 'LEFT' WHERE school_id = '${B}'`)).affectedRows).toBe(0);
    expect((await as("lms_app", A, `DELETE FROM service_areas WHERE school_id = '${B}'`)).affectedRows).toBe(0);
  });
  it("a row cannot point at another school's row, even for a superuser", async () => {
    await expect(db.exec(`UPDATE students SET branch_id = '${id(200)}' WHERE id = '${id(106)}'`)).rejects.toThrow(/foreign key/);
  });
  it("a school cannot change its own plan, features or limits", async () => {
    await expect(as("lms_app", A, "UPDATE schools SET status = 'ACTIVE'")).rejects.toThrow(/permission denied/);
    await expect(as("lms_app", A, `INSERT INTO school_features (id, school_id, name, enabled) VALUES ('${id(901)}', '${A}', 'SMS', true)`))
      .rejects.toThrow(/permission denied/);
  });
  it("the platform role sees every school but no student details", async () => {
    expect((await as("lms_platform", null, "SELECT id FROM schools")).rows).toHaveLength(2);
    expect((await as("lms_platform", null, "SELECT id, status FROM users")).rows).toHaveLength(6);
    for (const sql of ["SELECT * FROM students", "SELECT * FROM bookings", "SELECT * FROM payments", "SELECT email FROM users"]) {
      await expect(as("lms_platform", null, sql)).rejects.toThrow(/permission denied/);
    }
  });
});

describe("no double bookings", () => {
  beforeEach(() => as("lms_app", A, booking(901)));

  it("refuses the same instructor and car, including the travel gap", async () => {
    await expect(as("lms_app", A, booking(902, { student: 7 }))).rejects.toThrow(/booking_instructor_free/);
    await expect(as("lms_app", A, booking(902, { student: 7, offset: 89 }))).rejects.toThrow(/booking_instructor_free/);
    await as("lms_app", A, booking(902, { student: 7, offset: 90 }));
  });
  it("a hold also blocks the time, and a cancelled booking frees it", async () => {
    await as("lms_app", A, booking(902, { student: 7, offset: 180, status: "HELD" }));
    await expect(as("lms_app", A, booking(903, { offset: 180 }))).rejects.toThrow(/exclusion constraint/);
    await as("lms_app", A, `UPDATE bookings SET status = 'CANCELLED' WHERE id = '${id(901)}'`);
    await as("lms_app", A, booking(904, { student: 7 }));
  });
  it("two schools can use the same time", () => as("lms_app", B, booking(905, { school: B, n: 200 })));
});

describe("lists that only grow", () => {
  const credit = (entry: number, key: string, reason = "PURCHASE") =>
    as("lms_app", A, `INSERT INTO credit_entries (id, school_id, student_id, branch_id, minutes, reason, once_key)
      VALUES ('${id(entry)}', '${A}', '${id(106)}', '${id(100)}', 60, '${reason}', '${key}')`);

  it("the same purchase cannot add credits twice", async () => {
    await credit(910, "purchase:1");
    await expect(credit(911, "purchase:1")).rejects.toThrow(/duplicate key/);
  });
  it("a manual adjustment needs a reason", () =>
    expect(credit(910, "adjust:1", "ADJUSTMENT")).rejects.toThrow(/credit_note/));
  it("nobody can edit or delete an entry", async () => {
    await credit(910, "purchase:1");
    await expect(as("lms_app", A, "UPDATE credit_entries SET minutes = 600")).rejects.toThrow(/permission denied/);
    await expect(db.exec("DELETE FROM credit_entries")).rejects.toThrow(/append-only/);
  });
});
