// Attacks on EVERY endpoint. The list comes from the running API, so a new endpoint is attacked without a change here.
import { randomUUID } from "node:crypto";
import { DiscoveryService, MetadataScanner, ModulesContainer, Reflector } from "@nestjs/core";
import { SignJWT } from "jose";
import { beforeEach, describe, expect, it } from "vitest";
import { RULE } from "../src/auth/access";
import { hashPassword } from "../src/auth/secrets";
import { codeFor, env, ownerLogin, PASSWORD } from "./harness";
import { a, api, as, at, b, inA, owner, student, today, useLessons, x } from "./lessons";
import { seedLessons } from "./seed";

useLessons();
const VERBS = ["GET", "POST", "PUT", "DELETE", "PATCH"];
interface Route { method: string; path: string; kind: string }
function routes(): Route[] {
  const out: Route[] = [], reflector = new Reflector();
  for (const { metatype, instance } of new DiscoveryService(api.app.get(ModulesContainer)).getControllers()) {
    for (const name of new MetadataScanner().getAllMethodNames(Object.getPrototypeOf(instance))) {
      const handler = instance[name];
      if (!Reflect.hasMetadata("path", handler)) continue;
      const base = Reflect.getMetadata("path", metatype as object) as string, own = Reflect.getMetadata("path", handler) as string;
      out.push({ method: VERBS[Reflect.getMetadata("method", handler) as number]!, path: `/${base}/${own}`.replace(/\/+/g, "/").replace(/(.)\/$/, "$1"), kind: reflector.getAllAndOverride<{ kind: string }>(RULE, [handler, metatype as any]).kind });
    }
  }
  return out;
}
/** An answer that is not JSON, such as a file, counts too: then only the status matters. */
const ask = async (r: { method: string }, path: string, token?: string, body: unknown = r.method === "GET" ? undefined : {}) => {
  const res = await fetch((await api.app.getUrl()) + path, { method: r.method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, text: await res.text() };
};
/** A few at the same time: fast, without flooding the database. */
async function each<T>(items: T[], work: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: 6 }, async () => { for (let i = queue.shift(); i !== undefined; i = queue.shift()) await work(i); }));
}
let n = 0;
async function portal(which: "admin" | "topsolves", schoolId: string) {
  const { subdomain, ownDomain } = await api.db.platform.school.findUniqueOrThrow({ where: { id: schoolId }, select: { subdomain: true, ownDomain: true } });
  const email = `attack${process.env.VITEST_WORKER_ID}-${++n}-${Date.now()}@x.example`;
  await api.db.platform.platformAdmin.create({ data: { email, passwordHash: await hashPassword(PASSWORD), isTopSolves: which === "topsolves", ...(which === "admin" ? { adminSchools: { create: { schoolId } } } : {}) } });
  const host = which === "admin" ? `admin.${ownDomain}` : `${subdomain}.${env.PLATFORM_DOMAIN}`;
  const { challenge } = (await api.call("POST", `/${which}/login`, { body: { host, email, password: PASSWORD } })).body;
  const { secret } = (await api.call("POST", `/${which}/two-step/setup`, { body: { challenge } })).body;
  return { challenge: challenge as string, token: (await api.call("POST", `/${which}/two-step`, { body: { challenge, code: codeFor(secret) } })).body.accessToken as string };
}
const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

describe("attacks on every endpoint", () => {
  let all: Route[];
  beforeEach(() => { all = routes(); });
  const outside = (r: Route) => r.path === "/cards/connect"; // asks Stripe itself, and a test never does that

  it("a forged, swapped or half-finished login opens nothing", async () => {
    const [admin, team] = [await portal("admin", a.schoolId), await portal("topsolves", a.schoolId)];
    const { refreshToken } = (await api.login("a", "student2", "SCHOOL_APP")).body.tokens, half = (await api.login("a", "owner", "OWNER_PORTAL")).body.challenge as string;
    expect([admin.token, team.token, refreshToken, half].every((t) => typeof t === "string" && t.length > 20)).toBe(true);
    const claims = JSON.parse(Buffer.from(owner.split(".")[1]!, "base64url").toString()) as Record<string, string>;
    const wrongKey = await new SignJWT(claims).setProtectedHeader({ alg: "HS256" }).sign(new TextEncoder().encode("a-guess-that-is-long-enough-to-sign"));
    const none = `${part({ alg: "none", typ: "JWT" })}.${part(claims)}.`, otherSchool = `${owner.split(".")[0]}.${part({ ...claims, school: b.schoolId })}.${owner.split(".")[2]}`;
    const bad = [undefined, "x", none, wrongKey, otherSchool, refreshToken, half, admin.challenge, team.challenge];
    // Who may knock where: every other kind of login must be refused as if there were none.
    const wrong: Record<string, (string | undefined)[]> = { allow: [...bad, admin.token, team.token], loggedIn: [...bad, admin.token, team.token], admin: [...bad, owner, student, team.token], topsolves: [...bad, owner, student, admin.token] };
    const open: string[] = [], closed = all.filter((r) => r.kind !== "public");
    expect(closed.length).toBeGreaterThan(120);
    await each(closed, async (r) => { for (const [i, t] of wrong[r.kind]!.entries()) { const { status } = await ask(r, r.path.replace(/:\w+/g, randomUUID()), t); if (status !== 401) open.push(`${r.method} ${r.path} #${i}: ${status}`); } });
    expect(open).toEqual([]);
    // The same logins do work where they belong, so the test above proves something.
    expect((await ask({ method: "GET" }, "/admin/me", admin.token)).status).toBe(200);
    expect((await ask({ method: "GET" }, "/topsolves/service", team.token)).status).toBe(200);
  }, 60_000);

  it("the ids of another school open and change nothing, for any role", async () => {
    const y = await seedLessons(api.db, b, { startTime: "00:00", endTime: "23:59" }), inB = <T>(work: Parameters<typeof api.db.inSchool<T>>[1]) => api.db.inSchool(b.schoolId, work);
    const ownerB = (await ownerLogin(api, "b")).accessToken, w = { schoolId: b.schoolId };
    expect((await ask({ method: "POST" }, "/payments/manual", ownerB, { id: randomUUID(), studentId: b.student1, productId: y.pack, priceCents: 50_000, method: "CASH", paidOn: today() })).status).toBe(201);
    const made = await ask({ method: "POST" }, "/bookings", ownerB, { studentId: b.student1, startsAt: at(4, "09:00"), pickupId: y.home1, reason: "test" });
    expect(made.status, made.text).toBe(201);
    const booking = JSON.parse(made.text).id as string, payment = await inB((tx) => tx.payment.findFirstOrThrow({ where: w }));
    const ids: [RegExp, string][] = [[/^\/students/, b.student1], [/^\/bookings/, booking], [/^\/payments/, payment.id], [/^\/products/, y.pack], [/^\/branches/, b.perth]];
    const instructor = await inB((tx) => tx.instructor.findFirstOrThrow({ where: w })), car = await inB((tx) => tx.resource.findFirstOrThrow({ where: w })), person = await inB((tx) => tx.user.findFirstOrThrow({ where: { ...w, email: "student1@b.example" } }));
    ids.push([/^\/instructors/, instructor.id], [/^\/vehicles/, car.id]);
    // One body with a likely value for every name, always with the other school's ids.
    const sink = { schoolId: b.schoolId, id: randomUUID(), studentId: b.student1, instructorId: instructor.id, branchId: b.perth, userId: person.id, productId: y.pack, pickupId: y.home1, addressId: y.home1, resourceId: car.id, toInstructorId: instructor.id, bookingId: booking, reason: "attack", expected: "FREE", startsAt: at(6, "09:00"), status: "LEFT", active: false, name: "Hacked", amountCents: 100, minutes: 60, expiresOn: "2035-01-01", street: "1 X St", suburb: "X", postcode: "6000", label: "X", lostMinutes: 0, priceCents: 1, method: "CASH", paidOn: today(), areas: [], startsOn: today(), endsOn: today() };
    const count = () => inB(async (tx) => JSON.stringify([await tx.booking.findMany({ where: w }), await tx.student.findMany({ where: w }), await tx.creditEntry.findMany({ where: w }), await tx.payment.findMany({ where: w }), await tx.refund.findMany({ where: w }), await tx.instructor.findMany({ where: w }), await tx.branch.findMany({ where: w }), await tx.product.findMany({ where: w }), await tx.user.findMany({ where: w, select: { id: true, name: true, status: true, passwordHash: true } }), await tx.address.findMany({ where: w })], (_, v: unknown) => (typeof v === "bigint" ? String(v) : v)));
    const before = await count(), teacher = await as("instructor1"), team = (await portal("topsolves", a.schoolId)).token, admin = (await portal("admin", a.schoolId)).token;
    const formOnly = new Set<string>(), likely = (field: string, message: string): unknown => {
      const known: Record<string, unknown> = { phone: "0400000000", city: "Perth", state: "WA", timeZone: "Australia/Perth", transmission: "AUTOMATIC", registration: "ABC123", description: "x", email: "new@b.example", effectiveFrom: "2030-01-01", fromDate: today(), toDate: "2035-01-01", fromTime: "09:00", toTime: "10:00", ratings: [{ skillId: person.id, rating: 3 }], wrong: ["no"], right: "yes", under18: false, birthDate: "2000-01-01", licenceExpiresOn: "2035-01-01", startedAt: at(0, "09:00"), testCentre: "X", expected: "FREE", token: "ExponentPushToken[x]", skillId: person.id, to: instructor.id, kind: "INVOICE", what: "STUDENTS", type: "TERMS", languages: [], suburbs: [], paidOn: today() };
      const option = /one of "(\w+)"/.exec(message)?.[1];
      return option ?? known[field] ?? (/array/.test(message) ? [] : /boolean/.test(message) ? true : /number/.test(message) ? 60 : /record|object/.test(message) ? {} : /UUID/i.test(message) ? person.id : /null/.test(message) ? null : "Hacked name");
    };
    const leaks: string[] = [], marks = ["@b.example", booking, payment.id];
    const mine = all.filter((r) => r.kind !== "public" && !outside(r) && !/logout|two-step|trusted/.test(r.path));
    for (const [who, token, kinds] of [["owner", owner, ["allow", "loggedIn"]], ["instructor", teacher, ["allow", "loggedIn"]], ["student", student, ["allow", "loggedIn"]], ["admin", admin, ["admin"]], ["topsolves", team, ["topsolves"]]] as const) {
      await each(mine.filter((r) => (kinds as readonly string[]).includes(r.kind)), async (r) => {
        const path = r.path.replace(/:date/, today()).replace(/:\w+/g, ids.find(([p]) => p.test(r.path))?.[1] ?? person.id);
        const q = r.method === "GET" ? `?studentId=${b.student1}&branchId=${b.perth}&instructorId=${instructor.id}&id=${person.id}&schoolId=${b.schoolId}&from=${today()}&to=${today()}&days=7&by=STUDENT` : "";
        let { status, text } = await ask(r, path + q, token, r.method === "GET" ? undefined : sink);
        // Refused only for its form? Then the form is corrected, until the attack reaches the real check.
        for (let body: Record<string, unknown> = { ...sink }, n = 0; status === 400 && r.method !== "GET" && n < 4; n++) {
          const why = JSON.parse(text) as { message: string; details?: { field: string; message: string }[] }, all = [why.message, ...(why.details ?? []).map((d) => d.message)].join(" ");
          for (const [, key] of all.matchAll(/"(\w+)"/g)) if (key! in body && /Unrecognized/.test(all)) { const { [key!]: _, ...rest } = body; body = rest; }
          for (const { field, message } of why.details ?? []) { const top = field.split(".")[0]!; if (top) body = { ...body, [top]: likely(top, message) }; }
          ({ status, text } = await ask(r, path, token, body));
        }
        // A read that refuses unknown search terms gets each of them alone, and then none.
        if (status === 400 && r.method === "GET") for (const term of [...q.slice(1).split("&"), `from=${today()}&to=${today()}&branchId=${b.perth}`, `studentId=${b.student1}&days=7`, ""]) {
          const next = await ask(r, `${path}?${term}`, token);
          if (marks.some((m) => next.text.includes(m)) || next.status >= 500) leaks.push(`${who} GET ${r.path}?${term}: ${next.status}`);
          if (next.status !== 400) ({ status, text } = next);
          if (r.path.includes(":") && next.status < 300) break;
        }
        if (status === 400) formOnly.add(`${r.method} ${r.path} ${text.slice(0, 200)}`);
        if (marks.some((m) => text.includes(m))) leaks.push(`${who} ${r.method} ${r.path}: ${status} shows data`);
        if (r.path.includes(":") && status < 300) leaks.push(`${who} ${r.method} ${r.path}: ${status}`);
        if (status >= 500) leaks.push(`${who} ${r.method} ${r.path}: ${status}`);
      });
    }
    expect(leaks).toEqual([]);
    expect(await count()).toBe(before);
    // These answer 400 to the end. Most of them have no id of another school to give.
    expect([...formOnly].filter((r) => r.split(" ")[1]!.includes(":")).sort()).toEqual([]);
  }, 90_000);

  it("hostile input is refused or harmless, and never breaks the API", async () => {
    const nasty = ["' OR 1=1 --", "'; DROP TABLE users; --", "../../../../etc/passwd", "%00", "<script>alert(1)</script>", "\u0000", "9".repeat(400), "{{7*7}}", "-1", "NaN"];
    const broken: string[] = [], team = (await portal("topsolves", a.schoolId)).token, admin = (await portal("admin", a.schoolId)).token;
    const names = ["cursor", "search", "q", "status", "type", "from", "to", "id", "studentId", "branchId", "days", "view", "host", "kind"];
    const run = (r: Route) => each(nasty, async (v) => {
      const e = encodeURIComponent(v), token = r.kind === "admin" ? admin : r.kind === "topsolves" ? team : owner;
      const { status, text } = await ask(r, r.path.replace(/:\w+/g, e) + `?${names.map((k) => `${k}=${e}`).join("&")}`, token);
      if (status >= 500 || /prisma|postgres|at .+\.ts:\d+/i.test(text)) broken.push(`${r.method} ${r.path} ${v.slice(0, 20)}: ${status} ${text.slice(0, 120)}`);
    });
    for (const r of all.filter((r) => r.method === "GET" && !/health/.test(r.path))) await run(r);
    for (const body of [null, [], "x", 1, { __proto__: { role: "OWNER" } }, { constructor: { prototype: { role: "OWNER" } } }]) await each(all.filter((r) => r.method !== "GET" && r.kind !== "public" && !outside(r) && !/logout/.test(r.path)), async (r) => {
      const { status } = await ask(r, r.path.replace(/:\w+/g, randomUUID()), r.kind === "admin" ? admin : r.kind === "topsolves" ? team : owner, body);
      if (status >= 500) broken.push(`${r.method} ${r.path} ${JSON.stringify(body)}: ${status}`);
    });
    expect(broken).toEqual([]);
  }, 60_000);

  it("nobody makes themselves more than they are", async () => {
    const before = await inA((tx) => tx.user.findMany({ where: { schoolId: a.schoolId }, select: { id: true, role: true }, orderBy: { id: "asc" } }));
    const more = { role: "OWNER", schoolId: b.schoolId, isTopSolves: true, status: "ACTIVE", creditMinutes: 9999, balanceMinutes: 9999, priceCents: 0 };
    await each(all.filter((r) => r.method !== "GET" && !outside(r) && ["allow", "loggedIn"].includes(r.kind) && !/logout|delete/.test(r.path)), async (r) => { await ask(r, r.path.replace(/:\w+/g, a.student1), student, more); });
    expect(await inA((tx) => tx.user.findMany({ where: { schoolId: a.schoolId }, select: { id: true, role: true }, orderBy: { id: "asc" } }))).toEqual(before);
    expect(await inA((tx) => tx.creditEntry.count({ where: { schoolId: a.schoolId } }))).toBe(0);
    expect((await ask({ method: "POST" }, "/payments/manual", student, { id: randomUUID(), studentId: a.student1, productId: x.pack, priceCents: 50_000, method: "CASH", paidOn: today() })).status).toBe(403);
  });
});
