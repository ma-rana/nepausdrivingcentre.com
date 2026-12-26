import { DiscoveryService, MetadataScanner, ModulesContainer, Reflector } from "@nestjs/core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { RULE } from "../src/auth/access";
import { codeFor, ownerLogin, PASSWORD, startApi, tokenIn, type Api } from "./harness";

let api: Api;
let a: Awaited<ReturnType<Api["reset"]>>["a"];
let b: typeof a;
beforeAll(async () => { api = await startApi(); });
afterAll(() => api.stop());
beforeEach(async () => { ({ a, b } = await api.reset()); });

const app = async (school: string, key: string) => (await api.login(school, key, "SCHOOL_APP")).body.tokens;
const events = async (type: string) =>
  api.db.inSchool(a.schoolId, (tx) => tx.securityEvent.count({ where: { schoolId: a.schoolId, type } }));

describe("two schools, and neither can see the other", () => {
  it("each owner sees only their own students", async () => {
    const [ownerA, ownerB] = [await ownerLogin(api, "a"), await ownerLogin(api, "b")];
    const listA = (await api.call("GET", "/students", { token: ownerA.accessToken })).body.items;
    const listB = (await api.call("GET", "/students", { token: ownerB.accessToken })).body.items;
    expect(listA.map((s: any) => s.id).sort()).toEqual([a.student1, a.student2, a.student3].sort());
    expect(listB.map((s: any) => s.id).sort()).toEqual([b.student1, b.student2, b.student3].sort());
    expect((await api.call("GET", `/students/${b.student1}`, { token: ownerA.accessToken })).status).toBe(404);
    expect((await api.call("GET", "/me", { token: ownerA.accessToken })).body.school.name).toBe("School A");
  });
  it("the same email is a different account in each school", async () => {
    const wrong = await api.call("POST", "/auth/login", {
      body: { school: { id: b.schoolId }, audience: "SCHOOL_APP", email: "student1@a.example", password: PASSWORD },
    });
    expect(wrong.body.code).toBe("WRONG_LOGIN");
  });
  it("asking for another school in the request changes nothing", async () => {
    const { accessToken } = await app("a", "instructor1");
    const res = await api.call("GET", `/students?schoolId=${b.schoolId}`, { token: accessToken });
    expect(res.status).toBe(400);
  });
});

describe("who sees what inside a school", () => {
  it("an instructor sees assigned students only", async () => {
    const { accessToken } = await app("a", "instructor1");
    const { items } = (await api.call("GET", "/students", { token: accessToken })).body;
    expect(items.map((s: any) => s.id).sort()).toEqual([a.student1, a.student2].sort());
    expect((await api.call("GET", `/students/${a.student3}`, { token: accessToken })).status).toBe(404);
  });
  it("a student sees only themselves", async () => {
    const { accessToken } = await app("a", "student1");
    expect((await api.call("GET", "/students", { token: accessToken })).body.items).toHaveLength(1);
    expect((await api.call("GET", `/students/${a.student1}`, { token: accessToken })).status).toBe(200);
    expect((await api.call("GET", `/students/${a.student2}`, { token: accessToken })).status).toBe(404);
  });
  it("only the owner reads the audit log", async () => {
    for (const key of ["student1", "instructor1"]) {
      expect((await api.call("GET", "/audit-log", { token: (await app("a", key)).accessToken })).status).toBe(403);
    }
    expect((await api.call("GET", "/audit-log", { token: (await ownerLogin(api, "a")).accessToken })).status).toBe(200);
  });
  it("pages through a list", async () => {
    const { accessToken: token } = await ownerLogin(api, "a");
    const one = (await api.call("GET", "/students?limit=2", { token })).body;
    const two = (await api.call("GET", `/students?limit=2&cursor=${one.nextCursor}`, { token })).body;
    expect([one.items.length, two.items.length, two.nextCursor]).toEqual([2, 1, null]);
  });
});

describe("every endpoint", () => {
  it("has an access rule, and the public ones are exactly these", () => {
    const modules = api.app.get(ModulesContainer);
    const reflector = new Reflector();
    const open: string[] = [], missing: string[] = [];
    for (const { metatype, instance } of new DiscoveryService(modules).getControllers()) {
      for (const name of new MetadataScanner().getAllMethodNames(Object.getPrototypeOf(instance))) {
        const handler = instance[name];
        if (!Reflect.hasMetadata("path", handler)) continue;
        const rule = reflector.getAllAndOverride<{ kind: string }>(RULE, [handler, metatype as any]);
        if (!rule) missing.push(name);
        else if (rule.kind === "public") open.push(name);
      }
    }
    expect(missing).toEqual([]);
    expect(open.sort()).toEqual([
      "adminLogin", "adminSetUp", "adminTwoStep", "document", "forgot", "health", "healthWorker", "login", "publicSchool", "refresh", "register", "resend", "reset", "site", "stripe", "topsolvesLogin", "topsolvesSetUp", "topsolvesTwoStep",
      "twoStep", "twoStepConfirm", "twoStepSetup", "verifyEmail",
    ]);
  });
  it("refuses a missing, broken or changed token", async () => {
    const { accessToken } = await app("a", "student1");
    for (const token of [undefined, "x", accessToken.slice(0, -4) + "AAAA"]) {
      expect((await api.call("GET", "/me", { token })).status).toBe(401);
    }
  });
  it("never sends office notes", async () => {
    await api.db.inSchool(a.schoolId, (tx) => tx.student.updateMany({ where: { schoolId: a.schoolId }, data: { officeNotes: "PRIVATE" } }));
    const res = await api.call("GET", "/students", { token: (await app("a", "student1")).accessToken });
    expect(JSON.stringify(res.body)).not.toContain("PRIVATE");
  });
});

describe("login", () => {
  it("answers the same for a wrong email and a wrong password", async () => {
    const one = await api.login("a", "nobody", "SCHOOL_APP");
    const two = await api.login("a", "student1", "SCHOOL_APP", { password: "wrong-password" });
    expect(one).toEqual(two);
    expect(await events("LOGIN_FAILED")).toBe(2);
  });
  it("keeps the app and the owner portal apart", async () => {
    expect((await api.login("a", "owner", "SCHOOL_APP")).body.code).toBe("WRONG_PORTAL");
    expect((await api.login("a", "student1", "OWNER_PORTAL")).body.code).toBe("WRONG_PORTAL");
  });
  it("stops guessing, even with the right password, and only for that address", async () => {
    const wrong = { password: "wrong-password", ip: "203.0.113.5" };
    for (let i = 0; i < 5; i++) expect((await api.login("a", "student1", "SCHOOL_APP", wrong)).status).toBe(401);
    expect((await api.login("a", "student1", "SCHOOL_APP", { ip: "203.0.113.5" })).status).toBe(429);
    expect((await api.login("a", "student1", "SCHOOL_APP", { ip: "203.0.113.6" })).status).toBe(200);
  });
  it("a locked account stops at once", async () => {
    const { accessToken, refreshToken } = await app("a", "student1");
    await api.db.inSchool(a.schoolId, (tx) => tx.user.updateMany({
      where: { schoolId: a.schoolId, email: "student1@a.example" }, data: { status: "LOCKED" } }));
    expect((await api.call("GET", "/me", { token: accessToken })).status).toBe(401);
    expect((await api.call("POST", "/auth/refresh", { body: { refreshToken } })).status).toBe(401);
    expect((await api.login("a", "student1", "SCHOOL_APP")).body.code).toBe("WRONG_LOGIN");
  });
});

describe("two-step login", () => {
  it("an owner gets nothing with the password alone", async () => {
    const { body } = await api.login("a", "owner", "OWNER_PORTAL");
    expect(body.next).toBe("SET_UP_TWO_STEP");
    expect(body.tokens).toBeUndefined();
    expect((await api.call("GET", "/me", { token: body.challenge })).status).toBe(401);
  });
  it("needs a correct code, and each code works once", async () => {
    const { secret } = await ownerLogin(api, "a");
    const { body } = await api.login("a", "owner", "OWNER_PORTAL");
    expect(body.next).toBe("TWO_STEP");
    const send = (code: string) => api.call("POST", "/auth/two-step", { body: { challenge: body.challenge, code } });
    expect((await send(codeFor(secret))).status).toBe(401); // already used during set-up
    const next = codeFor(secret, 1);
    expect((await send(next)).status).toBe(200);
    expect((await send(next)).status).toBe(401);
  });
  it("cannot be set up again by someone who knows the password", async () => {
    await ownerLogin(api, "a");
    const { body } = await api.login("a", "owner", "OWNER_PORTAL");
    expect((await api.call("POST", "/auth/two-step/setup", { body: { challenge: body.challenge } })).status).toBe(409);
  });
  it("a backup code works once", async () => {
    const { backupCodes } = await ownerLogin(api, "a");
    const { body } = await api.login("a", "owner", "OWNER_PORTAL");
    const send = () => api.call("POST", "/auth/two-step", { body: { challenge: body.challenge, code: backupCodes[0] } });
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(401);
  });
  it("stops guessing codes", async () => {
    await ownerLogin(api, "a");
    const { body } = await api.login("a", "owner", "OWNER_PORTAL");
    const send = () => api.call("POST", "/auth/two-step", { body: { challenge: body.challenge, code: "aaaaa-aaaaa" } });
    for (let i = 0; i < 5; i++) expect((await send()).status).toBe(401);
    expect((await send()).status).toBe(429);
  });
});

describe("staying logged in", () => {
  const refresh = (refreshToken: string) => api.call("POST", "/auth/refresh", { body: { refreshToken } });

  it("replaces the refresh token, and allows a quick retry", async () => {
    const { refreshToken } = await app("a", "student1");
    const [one, two] = await Promise.all([refresh(refreshToken), refresh(refreshToken)]);
    expect([one.status, two.status]).toEqual([200, 200]);
    expect(one.body.refreshToken).not.toBe(refreshToken);
  });
  it("an old token used later ends the whole login", async () => {
    const { refreshToken } = await app("a", "student1");
    const fresh = (await refresh(refreshToken)).body;
    await api.db.inSchool(a.schoolId, (tx) => tx.refreshToken.updateMany({
      where: { schoolId: a.schoolId, usedAt: { not: null } }, data: { usedAt: new Date(Date.now() - 60_000) } }));
    expect((await refresh(refreshToken)).status).toBe(401);
    expect((await refresh(fresh.refreshToken)).status).toBe(401);
    expect((await api.call("GET", "/me", { token: fresh.accessToken })).status).toBe(401);
    expect(await events("REFRESH_TOKEN_REUSED")).toBe(1);
  });
  it("log out ends this device; log out everywhere ends them all", async () => {
    const [one, two, three] = [await app("a", "student1"), await app("a", "student1"), await app("a", "student1")];
    await api.call("POST", "/auth/logout", { token: one.accessToken });
    expect((await api.call("GET", "/me", { token: one.accessToken })).status).toBe(401);
    expect((await api.call("GET", "/me", { token: two.accessToken })).status).toBe(200);
    await api.call("POST", "/auth/logout-all", { token: two.accessToken });
    expect((await api.call("GET", "/me", { token: three.accessToken })).status).toBe(401);
    expect((await refresh(three.refreshToken)).status).toBe(401);
  });
});

describe("register, confirm and reset", () => {
  const register = (email: string) => api.call("POST", "/auth/register", {
    body: {
      school: { id: a.schoolId }, name: "New Student", email, password: PASSWORD, phone: "0400000000",
      branchId: a.perth, transmission: "MANUAL",
    },
  });
  const login = () => api.login("a", "new", "SCHOOL_APP");

  it("a new student confirms the email before logging in, and starts as pending", async () => {
    expect((await register("New@a.example")).status).toBe(202);
    expect((await login()).body.code).toBe("EMAIL_NOT_CONFIRMED");
    const [message] = await api.mail();
    expect(message!.to).toBe("new@a.example");
    const body = { token: tokenIn(message!.text) };
    expect((await api.call("POST", "/auth/verify-email", { body })).status).toBe(200);
    expect((await api.call("POST", "/auth/verify-email", { body })).body.code).toBe("LINK_NOT_VALID");
    const { accessToken } = (await login()).body.tokens;
    expect((await api.call("GET", "/students", { token: accessToken })).body.items[0].status).toBe("PENDING");
  });
  it("does not reveal that an email is already used", async () => {
    const used = await register("student1@a.example");
    expect(used).toEqual(await register("fresh@a.example"));
    const subjects = (await api.mail()).map((m) => m.subject);
    expect(subjects).toContain("You already have an account at School A");
    expect((await api.login("a", "student1", "SCHOOL_APP")).status).toBe(200);
  });
  it("somebody who took another person's email first loses it", async () => {
    await register("new@a.example"); await api.mail(); // the stranger, with a password they know
    await register("new@a.example"); // later the real person
    const [message] = await api.mail(), password = "my-own-long-password";
    expect((await api.call("POST", "/auth/reset-password", { body: { token: tokenIn(message!.text), password } })).status).toBe(200);
    expect((await login()).status).toBe(401);
    expect((await api.login("a", "new", "SCHOOL_APP", { password })).status).toBe(200);
  });
  it("a branch of another school is refused", async () => {
    const res = await api.call("POST", "/auth/register", {
      body: { school: { id: a.schoolId }, name: "X", email: "x@a.example", password: PASSWORD, phone: "0400000000", branchId: b.perth, transmission: "MANUAL" },
    });
    expect(res.body.code).toBe("BRANCH_NOT_FOUND");
  });
  it("a reset link works once, changes the password and ends every login", async () => {
    const before = await app("a", "student1");
    const forgot = (email: string) => api.call("POST", "/auth/forgot-password", { body: { school: { id: a.schoolId }, email } });
    expect(await forgot("student1@a.example")).toEqual(await forgot("nobody@a.example"));
    const messages = await api.mail();
    expect(messages).toHaveLength(1);
    const body = { token: tokenIn(messages[0]!.text), password: "a-brand-new-password" };
    expect((await api.call("POST", "/auth/reset-password", { body })).status).toBe(200);
    expect((await api.call("POST", "/auth/reset-password", { body })).body.code).toBe("LINK_NOT_VALID");
    expect((await api.call("GET", "/me", { token: before.accessToken })).status).toBe(401);
    expect((await api.login("a", "student1", "SCHOOL_APP")).status).toBe(401);
    expect((await api.login("a", "student1", "SCHOOL_APP", { password: body.password })).status).toBe(200);
  });
  it("a school A link cannot be turned into a school B link", async () => {
    await api.call("POST", "/auth/forgot-password", { body: { school: { id: a.schoolId }, email: "student1@a.example" } });
    const token = tokenIn((await api.mail())[0]!.text).replace(a.schoolId, b.schoolId);
    expect((await api.call("POST", "/auth/reset-password", { body: { token, password: "a-brand-new-password" } })).body.code).toBe("LINK_NOT_VALID");
  });
});

describe("secrets stay secret", () => {
  it("the database holds no usable token, code or job link", async () => {
    const owner = await ownerLogin(api, "a");
    const user = await api.db.inSchool(a.schoolId, (tx) => tx.user.findFirstOrThrow({ where: { schoolId: a.schoolId, role: "OWNER" } }));
    expect(user.totpSecretEnc).not.toContain(owner.secret);
    const rows = await api.db.inSchool(a.schoolId, async (tx) => JSON.stringify([
      await tx.refreshToken.findMany(), await tx.backupCode.findMany(), await tx.securityEvent.findMany(), await tx.auditLog.findMany()]));
    for (const secret of [owner.refreshToken, owner.backupCodes[0]!, "owner@a.example"]) expect(rows).not.toContain(secret);
  });
});
