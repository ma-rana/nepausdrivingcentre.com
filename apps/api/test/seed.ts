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

/** Hours, a car, an address and a checked licence for everyone, and two packages in each branch. */
export async function seedLessons(db: Database, s: Awaited<ReturnType<typeof seedSchool>>, hours = { startTime: "08:00", endTime: "18:00" }) {
  const { schoolId } = s;
  return db.inSchool(schoolId, async (tx) => {
    for (const [instructorId, registration] of [[s.instructor1, "TEST1"], [s.instructor2, "TEST2"]] as const) {
      await tx.instructorHours.createMany({ data: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ schoolId, instructorId, weekday, ...hours })) });
      await tx.resource.create({ data: { schoolId, instructorId, name: "Toyota Yaris", registration, transmission: "AUTOMATIC" } });
    }
    await tx.student.updateMany({ where: { schoolId }, data: { licenceCheckedAt: new Date(), licenceCheckedById: s.owner, licenceExpiresOn: new Date("2035-01-01") } });
    const home = async (studentId: string) =>
      (await tx.address.create({ data: { schoolId, studentId, label: "Home", street: "1 Test St", suburb: "Morley", postcode: "6062" } })).id;
    const product = async (branchId: string, name: string, priceCents: number, minutes: number | null) => (await tx.product.create({
      data: { schoolId, branchId, type: minutes ? "PACKAGE" : "SERVICE", name, description: "", priceCents, minutes, needsInstructor: !minutes },
    })).id;
    const pack = await product(s.perth, "10 lessons", 50_000, 600);
    await product(s.melbourne, "10 lessons", 50_000, 600);
    return { home1: await home(s.student1), home2: await home(s.student2), home3: await home(s.student3), pack, test: await product(s.perth, "Driving test", 30_000, null) };
  });
}
