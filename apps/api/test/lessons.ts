// Helpers for the lesson and credit tests. Each test file gets its own copy, with two new schools for each test.
import { randomUUID } from "node:crypto";
import { addDays, branchToday } from "@lms/shared";
import { afterAll, beforeAll, beforeEach, expect } from "vitest";
import { ownerLogin, startApi, type Api } from "./harness";
import { seedLessons } from "./seed";

export let api: Api;
export let a: Awaited<ReturnType<Api["reset"]>>["a"];
export let b: typeof a;
export let x: Awaited<ReturnType<typeof seedLessons>>;
export let owner: string;
export let student: string;
export function useLessons() {
  beforeAll(async () => { api = await startApi(); });
  afterAll(() => api.stop());
  beforeEach(async () => {
    ({ a, b } = await api.reset());
    x = await seedLessons(api.db, a, { startTime: "00:00", endTime: "23:59" }); // open all day, so "in 13 hours" always exists
    owner = (await ownerLogin(api, "a")).accessToken;
    student = await as("student1");
  });
}

export const as = async (key: string) => (await api.login("a", key, "SCHOOL_APP")).body.tokens.accessToken as string;
export const call = (method: string, path: string, body?: unknown, token = owner) => api.call(method, path, { token, body });
export const inA = <T>(work: Parameters<typeof api.db.inSchool<T>>[1]) => api.db.inSchool(a.schoolId, work);
export const today = () => branchToday("Australia/Perth");
export const at = (days: number, time: string) => new Date(`${addDays(today(), days)}T${time}:00+08:00`).toISOString();

export const sale = (studentId = a.student1, more = {}) => ({ id: randomUUID(), studentId, productId: x.pack, priceCents: 50_000, method: "CASH", paidOn: today(), ...more });
export const sell = async (studentId?: string) => expect((await call("POST", "/payments/manual", sale(studentId))).status).toBe(201);
export const account = async (id = a.student1) => (await call("GET", `/students/${id}/account`)).body;
export const left = async (id?: string) => (await account(id)).balanceMinutes as number;
export const book = (startsAt: string, o: { id?: string; token?: string; more?: object } = {}) => {
  const id = o.id ?? a.student1;
  return call("POST", "/bookings", { studentId: id, startsAt, pickupId: id === a.student2 ? x.home2 : x.home1, ...o.more }, o.token ?? student);
};
/** The first free time: about 12 hours ahead, so a change is late. */
export const soon = async () => (await call("GET", `/availability?studentId=${a.student1}&days=3`)).body.days.flatMap((d: any) => d.times)[0] as string;
export const cancel = (id: string, expected: string, token = student, more = {}) => call("POST", `/bookings/${id}/cancel`, { expected, ...more }, token);
export const setting = (name: string, value: any) => inA((tx) => tx.setting.create({ data: { schoolId: a.schoolId, scope: "SCHOOL", name, value } }));
export const intoPast = (id: string, minutes: number) => inA(async (tx) => {
  const from = new Date(Date.now() - minutes * 60_000), to = new Date(from.getTime() + 3_600_000);
  await tx.booking.updateMany({ where: { schoolId: a.schoolId, id }, data: { startsAt: from, blockedFrom: from, endsAt: to, blockedTo: to } });
});
