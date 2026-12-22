import { startingChecklist } from "@lms/shared";
import { beforeEach, expect, it } from "vitest";
import { a, api, as, call, inA, owner, student, useLessons } from "./lessons";

useLessons();
beforeEach(async () => { await api.db.platform.checklistItem.createMany({ data: startingChecklist(a.schoolId) }); });
const items = async () => (await call("GET", "/checklist")).body.items as any[];
const answer = (id: string, body: object, token = owner) => call("POST", `/checklist/${id}/status`, body, token);
const ready = (title: string) => api.db.platform.checklistItem.updateMany({ where: { schoolId: a.schoolId, title }, data: { status: "READY_TO_CHECK" } });

it("the owner sees both sides, and only the owner can finish what Top Solves built", async () => {
  expect(await items()).toHaveLength(14);
  const one = (await items()).find((i) => i.title === "Bookings, packages and credits");
  expect((await answer(one.id, { status: "DONE" })).status).toBe(409); // not ready yet
  await ready(one.title);
  expect((await answer(one.id, { status: "IN_PROGRESS" })).status).toBe(400); // what should change?
  expect((await answer(one.id, { status: "IN_PROGRESS", note: "The price is too small to read" })).status).toBe(200);
  await ready(one.title);
  const both = await Promise.all([answer(one.id, { status: "DONE" }), answer(one.id, { status: "DONE" })]);
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  expect((await items()).find((i) => i.id === one.id)).toMatchObject({ status: "DONE", approvedOn: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) });
  expect(await inA((tx) => tx.auditLog.count({ where: { schoolId: a.schoolId, action: "checklist.changed" } }))).toBe(2);
});
it("the school says it sent its part, and cannot approve that itself", async () => {
  const mine = (await items()).find((i) => i.side === "SCHOOL");
  expect((await answer(mine.id, { status: "DONE" })).status).toBe(409);
  expect((await answer(mine.id, { status: "READY_TO_CHECK", note: "In the shared folder" })).status).toBe(200);
  expect((await answer(mine.id, { status: "DONE" })).status).toBe(409);
});
it("is not for students or instructors", async () => {
  for (const token of [student, await as("instructor1")]) expect((await call("GET", "/checklist", undefined, token)).status).toBe(403);
});
