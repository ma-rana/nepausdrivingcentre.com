import type { LimitName } from "@lms/shared";
import { z } from "zod";
import type { Principal } from "../auth/access";
import type { Tx } from "../core/database";
import { AppError, notFound } from "../core/errors";
import type { Prisma } from "../generated/prisma/client";

export const day = (d: Date) => d.toISOString().slice(0, 10);
export const toDate = (d: string) => new Date(`${d}T00:00:00Z`);
export const actor = (who: Principal) => ({ type: "USER", id: who.userId }) as const;

/** An id from the address bar. Anything that is not an id is simply "not found". */
export function idFrom(param: string): string {
  const id = z.uuid().safeParse(param).data;
  if (!id) throw notFound();
  return id;
}

/** Which records this person may reach. Row-level security has already removed other schools. */
export function studentReach({ schoolId, userId, scope }: Principal): Prisma.StudentWhereInput {
  if (scope === "ALL") return { schoolId };
  if (scope === "ASSIGNED") return { schoolId, instructor: { userId } };
  return { schoolId, userId };
}
export const instructorReach = ({ schoolId, userId, scope }: Principal): Prisma.InstructorWhereInput =>
  scope === "ALL" ? { schoolId } : { schoolId, userId };

/** Names of the fields that changed. Values can be personal, so the audit log gets only the names. */
export function changed(before: object, after: object): string[] {
  const old = before as Record<string, unknown>;
  return Object.entries(after).filter(([k, v]) => JSON.stringify(old[k]) !== JSON.stringify(v)).map(([k]) => k);
}

/** One at a time for each school and limit, so two requests cannot both take the last place. */
const lock = (tx: Tx, key: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;

const COUNT: Record<LimitName, (tx: Tx, schoolId: string) => Promise<number>> = {
  INSTRUCTORS: (tx, schoolId) => tx.instructor.count({ where: { schoolId, user: { status: "ACTIVE" } } }),
  // Phase 3 widens this to the plan's full definition: a booking, a session left, or a recent lesson.
  ACTIVE_STUDENTS: (tx, schoolId) => tx.student.count({ where: { schoolId, status: "ACTIVE" } }),
  BRANCHES: (tx, schoolId) => tx.branch.count({ where: { schoolId, status: "ACTIVE" } }),
};

export async function usage(tx: Tx, schoolId: string) {
  const { plan, schoolLimits: limits } = await tx.school.findUniqueOrThrow({
    where: { id: schoolId },
    select: { plan: true, schoolLimits: { where: { OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] } } },
  });
  const standard: Record<LimitName, number> = {
    INSTRUCTORS: plan.maxInstructors, ACTIVE_STUDENTS: plan.maxActiveStudents, BRANCHES: plan.maxBranches,
  };
  const names = Object.keys(standard) as LimitName[];
  const result = [];
  for (const name of names) {
    result.push({ name, used: await COUNT[name](tx, schoolId), max: limits.find((l) => l.name === name)?.value ?? standard[name] });
  }
  return result;
}

/** Call before adding one more. Nobody already there is ever removed. */
export async function requireRoom(tx: Tx, schoolId: string, name: LimitName): Promise<void> {
  await lock(tx, `limit:${schoolId}:${name}`);
  const { used, max } = (await usage(tx, schoolId)).find((u) => u.name === name)!;
  if (used >= max) {
    throw new AppError(409, "PLAN_LIMIT", "Your plan has no more places. Contact Top Solves for a bigger plan.", { name, used, max });
  }
}

export async function requireOpen(tx: Tx, schoolId: string): Promise<void> {
  const { status } = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { status: true } });
  if (status === "LIMITED") throw new AppError(409, "SCHOOL_LIMITED", "New students cannot be added right now");
}

const STUDENTS_PER_INSTRUCTOR = 15;

/** The branch's own value first, then the school's, then the starting value. */
export async function studentsPerInstructor(tx: Tx, schoolId: string, branchId: string): Promise<number> {
  const rows = await tx.setting.findMany({ where: { schoolId, name: "studentsPerInstructor", scope: { in: [branchId, "SCHOOL"] } } });
  const row = rows.find((r) => r.scope === branchId) ?? rows[0];
  return z.number().int().min(0).safeParse(row?.value).data ?? STUDENTS_PER_INSTRUCTOR;
}

/** Checks that an instructor can take `extra` more active students, and holds the place. */
export async function requireInstructorRoom(tx: Tx, schoolId: string, instructorId: string, extra: number): Promise<void> {
  await lock(tx, `instructor:${instructorId}`);
  const instructor = await tx.instructor.findFirstOrThrow({ where: { schoolId, id: instructorId } });
  const max = instructor.maxActiveStudents ?? (await studentsPerInstructor(tx, schoolId, instructor.branchId));
  const used = await tx.student.count({ where: { schoolId, instructorId, status: "ACTIVE" } });
  if (extra > 0 && used + extra > max) {
    throw new AppError(409, "INSTRUCTOR_FULL", "This instructor has no more places. Choose another, or raise their limit.", { used, max });
  }
}

/** Creates a login that has no password yet. The invitation email lets the person choose one. */
export async function newUser(tx: Tx, data: Pick<Prisma.UserUncheckedCreateInput, "schoolId" | "email" | "name" | "phone" | "role">) {
  const [user] = await tx.user.createManyAndReturn({ data: { ...data, passwordHash: "!" }, skipDuplicates: true });
  if (!user) throw new AppError(409, "EMAIL_IN_USE", "This email already has an account at your school");
  return user;
}
