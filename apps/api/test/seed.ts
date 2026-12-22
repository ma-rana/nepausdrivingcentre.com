import { randomUUID } from "node:crypto";
import type { Database } from "../src/core/database";

/** A school with two branches, an owner, two instructors and three students, all invented. */
export async function seedSchool(
  db: Database,
  o: { subdomain: string; name: string; ownDomain: string | null; emailDomain: string; passwordHash: string },
) {
  // Two schools are seeded at the same time, so "create it if it is missing" must be one database step.
  await db.platform.plan.createMany({
    data: { code: "SCHOOL", name: "School", monthlyCents: 6900, maxInstructors: 5, maxActiveStudents: 150, maxBranches: 3 },
    skipDuplicates: true,
  });
  const plan = await db.platform.plan.findUniqueOrThrow({ where: { code: "SCHOOL" } });
  const { id: schoolId } = await db.platform.school.create({
    data: { name: o.name, subdomain: o.subdomain, ownDomain: o.ownDomain, planId: plan.id }, select: { id: true },
  });
  return db.inSchool(schoolId, async (tx) => {
    const [perth, melbourne] = [randomUUID(), randomUUID()];
    await tx.branch.createMany({
      data: [
        { id: perth, schoolId, name: "Perth", city: "Perth", state: "WA", timeZone: "Australia/Perth" },
        { id: melbourne, schoolId, name: "Melbourne", city: "Melbourne", state: "VIC", timeZone: "Australia/Melbourne" },
      ],
    });
    const user = async (key: string, role: "OWNER" | "INSTRUCTOR" | "STUDENT") => (await tx.user.create({
      data: {
        schoolId, role, email: `${key}@${o.emailDomain}`, name: `Test ${key}`,
        passwordHash: o.passwordHash, emailVerifiedAt: new Date(),
      },
    })).id;
    const instructor = async (key: string, branchId: string) => (await tx.instructor.create({
      data: { schoolId, branchId, userId: await user(key, "INSTRUCTOR"), licenceNumber: "TEST", licenceExpiresOn: new Date("2035-01-01") },
    })).id;
    const student = async (key: string, branchId: string, instructorId: string) => (await tx.student.create({
      data: { schoolId, branchId, instructorId, userId: await user(key, "STUDENT"), transmission: "AUTOMATIC", status: "ACTIVE" },
    })).id;

    const owner = await user("owner", "OWNER");
    const [i1, i2] = [await instructor("instructor1", perth), await instructor("instructor2", melbourne)];
    return {
      schoolId, perth, melbourne, owner, instructor1: i1, instructor2: i2,
      student1: await student("student1", perth, i1),
      student2: await student("student2", perth, i1),
      student3: await student("student3", melbourne, i2),
    };
  });
}
