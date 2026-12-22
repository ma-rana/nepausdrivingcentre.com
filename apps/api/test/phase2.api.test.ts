import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ExpiryWarnings } from "../src/people/expiry";
import { ownerLogin, PASSWORD, startApi, tokenIn, type Api } from "./harness";

let api: Api;
let a: Awaited<ReturnType<Api["reset"]>>["a"];
let b: typeof a;
let owner: string;
beforeAll(async () => { api = await startApi(); });
afterAll(() => api.stop());
beforeEach(async () => {
  ({ a, b } = await api.reset());
  owner = (await ownerLogin(api, "a")).accessToken;
});

const as = async (key: string) => (await api.login("a", key, "SCHOOL_APP")).body.tokens.accessToken as string;
const call = (method: string, path: string, body?: unknown, token = owner) => api.call(method, path, { token, body });
const inA = <T>(work: Parameters<typeof api.db.inSchool<T>>[1]) => api.db.inSchool(a.schoolId, work);
const audit = (action: string) => inA((tx) => tx.auditLog.findMany({ where: { schoolId: a.schoolId, action } }));
const limit = (name: string, value: number, endsAt?: Date) => api.db.platform.schoolLimit.create({ data: { schoolId: a.schoolId, name, value, endsAt } });
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

const person = { phone: "0400 000 000", transmission: "AUTOMATIC", under18: false };
const newStudent = (n: number | string, more = {}) => ({ ...person, name: `New ${n}`, email: `new${n}@a.example`, branchId: a.perth, ...more });
const newInstructor = (n: number | string) =>
  ({ name: `Teacher ${n}`, email: `teacher${n}@a.example`, phone: "0400 000 001", licenceNumber: "X1", licenceExpiresOn: "2035-01-01", branchId: a.perth });
const addStudent = async (n: number | string, more = {}) => (await call("POST", "/students", newStudent(n, more))).body.id as string;
const check = (id: string, expiresOn = "2035-01-01", token = owner) => call("POST", `/students/${id}/licence-check`, { expiresOn }, token);
const approve = (id: string) => call("POST", `/students/${id}/status`, { status: "ACTIVE" });

describe("permissions", () => {
  it("students and instructors cannot do the owner's work", async () => {
    for (const token of [await as("student1"), await as("instructor1")]) {
      const tries: [string, string, unknown?][] = [
        ["GET", "/overview"], ["GET", "/branches"], ["POST", "/branches", {}], ["PUT", `/branches/${a.perth}`, {}],
        ["POST", "/students", {}], ["PUT", `/students/${a.student1}`, {}], ["POST", `/students/${a.student1}/status`, {}],
        ["PUT", `/students/${a.student1}/placement`, {}], ["POST", "/instructors", {}], ["PUT", `/instructors/${a.instructor1}`, {}],
        ["POST", `/instructors/${a.instructor1}/active`, {}], ["POST", `/instructors/${a.instructor1}/move-students`, {}],
        ["PUT", `/instructors/${a.instructor1}/areas`, {}], ["POST", "/vehicles", {}], ["PUT", `/vehicles/${randomUUID()}`, {}],
      ];
      for (const [method, path, body] of tries) expect([path, (await call(method, path, body, token)).status]).toEqual([path, 403]);
    }
  });
  it("another school's records do not exist", async () => {
    const range = { fromDate: inDays(3), fromTime: "09:00", toDate: inDays(3), toTime: "10:00" };
    const tries: [string, string, unknown?][] = [
      ["GET", `/students/${b.student1}`], ["PUT", `/students/${b.student1}`, { ...person, name: "X" }],
      ["POST", `/students/${b.student1}/licence-check`, { expiresOn: "2035-01-01" }], ["POST", `/students/${b.student1}/status`, { status: "LEFT" }],
      ["PUT", `/students/${b.student1}/placement`, { branchId: a.perth, instructorId: null }],
      ["GET", `/instructors/${b.instructor1}`], ["PUT", `/instructors/${b.instructor1}/hours`, { days: [] }],
      ["POST", `/instructors/${b.instructor1}/time-off`, range], ["POST", `/instructors/${b.instructor1}/active`, { active: false }],
      ["PUT", `/branches/${b.perth}`, { name: "X", city: "X", phone: "", email: "" }], ["POST", `/branches/${b.perth}/active`, { active: false }],
      ["POST", "/vehicles", { instructorId: b.instructor1, name: "Car", registration: "1AB", transmission: "MANUAL" }],
    ];
    for (const [method, path, body] of tries) expect([path, (await call(method, path, body)).status]).toEqual([path, 404]);
    expect((await call("PUT", `/students/${a.student1}/placement`, { branchId: b.perth, instructorId: null })).status).toBe(400);
    expect((await call("PUT", `/students/${a.student1}/placement`, { branchId: a.perth, instructorId: b.instructor1 })).status).toBe(400);
    expect((await call("POST", "/students", newStudent(1, { branchId: b.perth }))).status).toBe(400);
  });
  it("an instructor reaches only their own hours and assigned students", async () => {
    const token = await as("instructor1");
    expect((await call("GET", "/instructors", undefined, token)).body.items.map((i: any) => i.id)).toEqual([a.instructor1]);
    expect((await call("GET", `/instructors/${a.instructor2}`, undefined, token)).status).toBe(404);
    expect((await call("PUT", `/instructors/${a.instructor1}/hours`, { days: [] }, token)).status).toBe(200);
    expect((await call("PUT", `/instructors/${a.instructor2}/hours`, { days: [] }, token)).status).toBe(404);
    expect((await check(a.student1, "2035-01-01", token)).status).toBe(200);
    expect((await check(a.student3, "2035-01-01", token)).status).toBe(404);
  });
  it("only the owner sees office notes", async () => {
    await call("PUT", `/students/${a.student1}`, { ...person, name: "Test", officeNotes: "PRIVATE" });
    expect((await call("GET", `/students/${a.student1}`)).body.officeNotes).toBe("PRIVATE");
    for (const key of ["student1", "instructor1"]) {
      expect(JSON.stringify((await call("GET", `/students/${a.student1}`, undefined, await as(key))).body)).not.toContain("PRIVATE");
    }
  });
  it("a paused school is read-only", async () => {
    await api.db.platform.school.update({ where: { id: a.schoolId }, data: { status: "PAUSED" }, select: { id: true } });
    expect((await call("GET", "/students")).status).toBe(200);
    expect((await call("POST", "/students", newStudent(1))).body.code).toBe("SCHOOL_PAUSED");
  });
});

describe("students", () => {
  it("add, invite, check the licence, approve", async () => {
    const id = await addStudent(1);
    expect((await api.login("a", "new1", "SCHOOL_APP", { password: "!" })).body.code).toBe("WRONG_LOGIN");
    const [mail] = await api.mail();
    expect(mail!.to).toBe("new1@a.example");
    await api.call("POST", "/auth/reset-password", { body: { token: tokenIn(mail!.text), password: PASSWORD } });
    expect((await api.login("a", "new1", "SCHOOL_APP")).body.next).toBe("DONE");

    expect((await approve(id)).body.code).toBe("LICENCE_NOT_CHECKED");
    expect((await check(id, "2020-01-01")).body.code).toBe("LICENCE_EXPIRED");
    expect((await check(id)).status).toBe(200);
    expect((await approve(id)).status).toBe(200);
    expect((await call("GET", `/students/${id}`)).body).toMatchObject({ status: "ACTIVE", licenceExpiresOn: "2035-01-01" });
    expect(await audit("student.status")).toHaveLength(1);
  });
  it("refuses a licence number instead of storing it", async () => {
    expect((await call("POST", `/students/${a.student1}/licence-check`, { expiresOn: "2035-01-01", licenceNumber: "1234567" })).status).toBe(400);
    expect((await call("POST", "/students", newStudent(1, { licenceNumber: "1234567" }))).status).toBe(400);
  });
  it("needs a guardian under 18", async () => {
    expect((await call("POST", "/students", newStudent(1, { under18: true }))).status).toBe(400);
    expect((await call("POST", "/students", newStudent(1, { under18: true, guardianName: "Parent", guardianPhone: "0400 000 002" }))).status).toBe(201);
  });
  it("refuses an email already used in this school, and allows one used in another", async () => {
    expect((await call("POST", "/students", newStudent("x", { email: "student1@a.example" }))).body.code).toBe("EMAIL_IN_USE");
    expect((await call("POST", "/students", newStudent("x", { email: "student1@b.example" }))).status).toBe(201);
  });
  it("refuses a status change that makes no sense", async () => {
    expect((await call("POST", `/students/${a.student1}/status`, { status: "PENDING" })).body.code).toBe("STATUS_NOT_POSSIBLE");
  });
  it("places a student only with an instructor of that branch who has the right car", async () => {
    const place = (instructorId: string | null, branchId = a.perth) => call("PUT", `/students/${a.student3}/placement`, { branchId, instructorId });
    expect((await place(a.instructor2)).body.code).toBe("INSTRUCTOR_NOT_FOUND");
    await call("POST", "/vehicles", { instructorId: a.instructor1, name: "Swift", registration: "1abc234", transmission: "MANUAL" });
    expect((await place(a.instructor1)).body.code).toBe("WRONG_TRANSMISSION");
    await call("POST", "/vehicles", { instructorId: a.instructor1, name: "Yaris", registration: "1abc235", transmission: "AUTOMATIC" });
    expect((await place(a.instructor1)).status).toBe(200);
    expect((await audit("student.placed"))[0]!.after).toEqual({ branchId: a.perth, instructorId: a.instructor1 });
  });
  it("a student manages only their own addresses", async () => {
    const token = await as("student1"), home = { label: "Home", street: "1 Test St", suburb: "Perth", postcode: "6000" };
    const added = await call("POST", `/students/${a.student1}/addresses`, home, token);
    expect(added.status).toBe(201);
    expect((await call("GET", `/students/${a.student1}`, undefined, token)).body.addresses).toEqual([{ ...home, id: added.body.id }]);
    expect((await call("POST", `/students/${a.student2}/addresses`, home, token)).status).toBe(404);
    expect((await call("DELETE", `/students/${a.student2}/addresses/${added.body.id}`, undefined, await as("student2"))).status).toBe(404);
    expect((await call("DELETE", `/students/${a.student1}/addresses/${added.body.id}`, undefined, token)).status).toBe(200);
  });
  it("keeps personal details out of the audit log", async () => {
    await call("PUT", `/students/${a.student1}`, { ...person, name: "Secretname", phone: "0499 999 999" });
    const rows = await inA((tx) => tx.auditLog.findMany({ where: { schoolId: a.schoolId } }));
    expect(JSON.stringify(rows)).not.toMatch(/Secretname|0499/);
    expect((await audit("student.changed"))[0]!.after).toEqual({ fields: expect.arrayContaining(["name", "phone"]) });
  });
});

describe("limits", () => {
  it("two approvals at the same time cannot both take the last place", async () => {
    const ids = [await addStudent(1), await addStudent(2), await addStudent(3)];
    for (const id of ids) await check(id);
    await limit("ACTIVE_STUDENTS", 4); // 3 are active already
    const results = await Promise.all(ids.map(approve));
    expect(results.map((r) => r.body.code ?? "OK").sort()).toEqual(["OK", "PLAN_LIMIT", "PLAN_LIMIT"]);
  });
  it("two placements at the same time cannot overfill an instructor", async () => {
    await inA((tx) => tx.instructor.updateMany({ where: { schoolId: a.schoolId, id: a.instructor1 }, data: { maxActiveStudents: 3 } }));
    const ids = [await addStudent(1), await addStudent(2)];
    for (const id of ids) { await check(id); await approve(id); }
    const results = await Promise.all(ids.map((id) => call("PUT", `/students/${id}/placement`, { branchId: a.perth, instructorId: a.instructor1 })));
    expect(results.map((r) => r.body.code ?? "OK").sort()).toEqual(["INSTRUCTOR_FULL", "OK"]);
  });
  it("counts instructors and branches, and an extra allowance ends on its date", async () => {
    await limit("INSTRUCTORS", 2);
    expect((await call("POST", "/instructors", newInstructor(1))).body.code).toBe("PLAN_LIMIT");
    await limit("BRANCHES", 9, new Date(Date.now() - 1000));
    const branch = (name: string) => call("POST", "/branches", { name, city: "Perth", state: "WA", phone: "", email: "" });
    expect((await branch("Third")).status).toBe(201);
    expect((await branch("Fourth")).body.code).toBe("PLAN_LIMIT");
  });
  it("a limited school takes no new students", async () => {
    await api.db.platform.school.update({ where: { id: a.schoolId }, data: { status: "LIMITED" }, select: { id: true } });
    expect((await call("POST", "/students", newStudent(1))).body.code).toBe("SCHOOL_LIMITED");
  });
});

describe("branches", () => {
  it("sets the time zone from the state and copies settings", async () => {
    await inA((tx) => tx.setting.create({ data: { schoolId: a.schoolId, scope: a.perth, name: "studentsPerInstructor", value: 7 } }));
    const { body } = await call("POST", "/branches", { name: "Joondalup", city: "Perth", state: "WA", phone: "", email: "", copyFrom: a.perth });
    expect((await call("GET", "/branches")).body.items.find((x: any) => x.id === body.id)).toMatchObject({ timeZone: "Australia/Perth", phone: null });
    expect(await inA((tx) => tx.setting.findMany({ where: { schoolId: a.schoolId, scope: body.id } }))).toMatchObject([{ name: "studentsPerInstructor", value: 7 }]);
  });
  it("learner rules have a start date, and a started rule is not rewritten", async () => {
    const rule = { effectiveFrom: "2020-01-01", requiredHours: 50, nightHours: 5, underAge: 25, logBookWording: "Test wording" };
    const add = (more = {}, id = a.perth) => call("POST", `/branches/${id}/learner-rules`, { ...rule, ...more });
    expect((await add()).status).toBe(201);
    expect((await add({ requiredHours: 80 })).body.code).toBe("RULE_STARTED");
    expect((await add({ effectiveFrom: inDays(30), requiredHours: 70 })).status).toBe(201);
    expect((await add({ effectiveFrom: inDays(30), requiredHours: 80 })).status).toBe(201);
    expect((await add({ nightHours: 60 })).status).toBe(400);
    expect((await add({}, b.perth)).status).toBe(404);
    expect((await call("GET", `/branches/${b.perth}/learner-rules`)).status).toBe(404);
    expect((await call("GET", `/branches/${a.perth}/learner-rules`)).body.items.map((r: any) => r.requiredHours)).toEqual([80, 50]);
    expect((await call("GET", `/branches/${a.perth}/learner-rules`, undefined, await as("student1"))).status).toBe(403);
  });
  it("closes only when its students have moved", async () => {
    expect((await call("POST", `/branches/${a.melbourne}/active`, { active: false })).body.code).toBe("BRANCH_HAS_STUDENTS");
    await call("POST", `/students/${a.student3}/status`, { status: "LEFT" });
    expect((await call("POST", `/branches/${a.melbourne}/active`, { active: false })).body.status).toBe("CLOSED");
    expect((await call("POST", "/students", newStudent(1, { branchId: a.melbourne }))).body.code).toBe("BRANCH_NOT_FOUND");
  });
});

describe("instructors, hours and cars", () => {
  const url = () => `/instructors/${a.instructor2}`;
  const detail = async () => (await call("GET", url())).body;
  it("adds and invites an instructor", async () => {
    expect((await call("POST", "/instructors", newInstructor(1))).status).toBe(201);
    expect((await api.mail()).map((m) => m.to)).toEqual(["teacher1@a.example"]);
  });
  it("saves weekly hours, one different day and a day off", async () => {
    const morning = { startTime: "09:00", endTime: "12:00" }, afternoon = { startTime: "13:00", endTime: "17:00" };
    expect((await call("PUT", `${url()}/hours`, { days: [{ weekday: 1, ranges: [morning, afternoon] }] })).status).toBe(200);
    expect((await call("PUT", `${url()}/hours`, { days: [{ weekday: 1, ranges: [morning, { startTime: "11:00", endTime: "13:00" }] }] })).status).toBe(400);
    expect((await call("PUT", `${url()}/hours`, { days: [{ weekday: 1, ranges: [{ startTime: "12:00", endTime: "09:00" }] }] })).status).toBe(400);
    await call("PUT", `${url()}/days/${inDays(5)}`, { ranges: [morning] });
    await call("PUT", `${url()}/days/${inDays(6)}`, { ranges: [] });
    expect((await call("PUT", `${url()}/days/${inDays(-3)}`, { ranges: [] })).body.code).toBe("DATE_IN_PAST");
    let i = await detail();
    expect(i.hours).toHaveLength(2);
    expect(i.days).toEqual([{ date: inDays(5), ranges: [morning] }, { date: inDays(6), ranges: [] }]);
    await call("PUT", `${url()}/days/${inDays(6)}`, { ranges: null });
    i = await detail();
    expect(i.days).toHaveLength(1);
  });
  it("time off is entered on the branch's clock, and a skipped hour is refused", async () => {
    // Melbourne is UTC+11 in January, and its clock skips 02:00 to 03:00 on 7 October 2035.
    const off = { fromDate: "2035-01-15", fromTime: "09:00", toDate: "2035-01-15", toTime: "10:00" };
    expect((await call("POST", `${url()}/time-off`, off)).status).toBe(201);
    const { timeOff } = await detail();
    expect(timeOff[0].startsAt).toBe("2035-01-14T22:00:00.000Z");
    expect((await call("POST", `${url()}/time-off`, { ...off, fromDate: "2035-10-07", fromTime: "02:30", toDate: "2035-10-07" })).body.code).toBe("TIME_DOES_NOT_EXIST");
    expect((await call("DELETE", `/instructors/${a.instructor1}/time-off/${timeOff[0].id}`)).status).toBe(404);
    expect((await call("DELETE", `${url()}/time-off/${timeOff[0].id}`)).status).toBe(200);
  });
  it("changes a car and takes it off the road", async () => {
    await call("POST", "/vehicles", { instructorId: a.instructor2, name: "Yaris", registration: "1abc234", transmission: "AUTOMATIC" });
    const [car] = (await detail()).vehicles;
    expect(car).toMatchObject({ registration: "1ABC234", registrationExpiresOn: null });
    await call("PUT", `/vehicles/${car.id}`, { name: "Yaris", registration: "1ABC234", transmission: "AUTOMATIC", insuranceExpiresOn: "2030-05-01" });
    await call("POST", `/vehicles/${car.id}/time-off`, { fromDate: inDays(3), fromTime: "09:00", toDate: inDays(4), toTime: "17:00" });
    expect((await detail()).vehicles[0]).toMatchObject({ insuranceExpiresOn: "2030-05-01", timeOff: [{ reason: null }] });
    expect((await audit("vehicle.changed"))[0]!.after).toMatchObject({ fields: ["insuranceExpiresOn"] });
  });
  it("someone who leaves hands over their students, then loses access at once", async () => {
    const token = await as("instructor1"), path = `/instructors/${a.instructor1}`;
    expect((await call("POST", `${path}/active`, { active: false })).body.code).toBe("INSTRUCTOR_HAS_STUDENTS");
    expect((await call("POST", `${path}/move-students`, { toInstructorId: a.instructor2 })).body.code).toBe("INSTRUCTOR_NOT_FOUND"); // other branch
    const other = (await call("POST", "/instructors", newInstructor(1))).body.id;
    expect((await call("POST", `${path}/move-students`, { toInstructorId: other })).status).toBe(200);
    expect((await call("GET", `/instructors/${other}`)).body.students).toBe(2);
    expect((await call("POST", `${path}/active`, { active: false })).status).toBe(200);
    expect((await call("GET", "/me", undefined, token)).status).toBe(401);
    expect((await api.login("a", "instructor1", "SCHOOL_APP")).status).toBe(401);
  });
});

describe("expiry warnings", () => {
  const set = (days: number) => inA((tx) => tx.instructor.updateMany({
    where: { schoolId: a.schoolId, id: a.instructor1 }, data: { licenceExpiresOn: new Date(inDays(days)) } }));
  const run = () => api.app.get(ExpiryWarnings).runFor(a.schoolId);
  const titles = async () => (await inA((tx) => tx.notification.findMany({ where: { schoolId: a.schoolId }, orderBy: { id: "asc" } }))).map((n) => n.title);
  it("warns the owner once at 60 days and once at 14", async () => {
    await set(70); await run();
    expect(await titles()).toEqual([]);
    await set(40); await run(); await run();
    expect(await titles()).toHaveLength(1);
    await set(10); await run(); await run();
    expect(await titles()).toHaveLength(2);
    expect((await call("GET", "/overview")).body.expiring).toMatchObject([{ kind: "INSTRUCTOR_LICENCE", label: "Test instructor1" }]);
  });
});
