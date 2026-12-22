import { expect, it } from "vitest";
import { LessonMessages } from "../src/booking/messages";
import { Jobs } from "../src/jobs/jobs";
import { cleanJpeg } from "../src/progress/sketches";
import { env } from "./harness";
import { a, api, as, at, book, call, inA, intoPast, left, owner, sell, student, useLessons } from "./lessons";

useLessons();
const start = () => call("POST", "/lesson-cards/starter", {});
const content = async (token = owner) => (await call("GET", "/lesson-cards", undefined, token)).body;
const approveAll = async (token: string) => {
  const { cards, questions } = await content(token);
  for (const c of cards) expect((await call("POST", `/lesson-cards/${c.id}/check`, {}, token)).status).toBe(200);
  for (const q of questions) expect((await call("POST", `/questions/${q.id}/check`, {}, token)).status).toBe(200);
};
/** A lesson that started half an hour ago, and everything the instructor's phone loads. */
async function lesson() {
  await sell();
  const teacher = await as("instructor1"), { id } = (await book(at(4, "09:00"))).body;
  await intoPast(id, 30);
  return { teacher, id, kit: (await call("GET", `/bookings/${id}/kit`, undefined, teacher)).body };
}
const finish = (id: string, token: string, more: object) => call("POST", `/bookings/${id}/finish`, { startedAt: new Date(Date.now() - 1_800_000).toISOString(), ...more }, token);

it("students see a card only after an instructor of their own state has approved it", async () => {
  expect((await start()).status).toBe(200);
  expect((await start()).status).toBe(409);
  const all = await content();
  expect([all.skills.length, all.cards.length, all.questions.length]).toEqual([11, 22, 100]);
  expect(all.cards.every((c: any) => !c.published)).toBe(true);
  expect((await content(student)).cards).toEqual([]);
  const perth = await as("instructor1"), melbourne = await as("instructor2");
  const card = (await content(perth)).cards[0];
  expect(card.state).toBe("WA");
  expect((await call("POST", `/lesson-cards/${card.id}/check`, {}, melbourne)).status).toBe(404); // another state's rules
  for (const token of [owner, student]) expect((await call("POST", `/lesson-cards/${card.id}/check`, {}, token)).status).toBe(403);
  expect((await call("POST", `/lesson-cards/${card.id}/check`, {}, perth)).status).toBe(200);
  const mine = await content(student);
  expect(mine).toMatchObject({ questions: [], nextCardId: card.id, cards: [{ id: card.id, read: false, checkedBy: null }] });
  expect((await content(await as("student3"))).cards).toEqual([]); // Melbourne
  expect((await content()).cards.find((c: any) => c.id === card.id).checkedBy).toBe("Test instructor1");
  expect((await call("POST", `/lesson-cards/${card.id}/read`, {}, student)).status).toBe(200);
  expect((await content(student)).cards[0].read).toBe(true);
  // A changed card must be approved again.
  const { skillId, goal, steps, commonMistake, safetyCheck } = card;
  expect((await call("POST", "/lesson-cards", { skillId, state: "WA", goal: `${goal}!`, steps, commonMistake, safetyCheck })).body.id).toBe(card.id);
  expect((await content(student)).cards).toEqual([]);
});

it("a finished lesson gives the student feedback, exactly once", async () => {
  await start(); await approveAll(await as("instructor1"));
  const { teacher, id, kit } = await lesson(), before = await left();
  expect(kit.skills).toHaveLength(11);
  expect(kit.todaySkillId).toBe(kit.skills[0].id);
  const [today, next] = [kit.skills[0].id, kit.skills[2].id], asked = kit.questions.filter((q: any) => q.skillId === today).slice(0, 3);
  const answers = asked.map((q: any, n: number) => ({ id: q.id, answer: q.answers.find((x: any) => x.correct === (n > 0)).text })); // the first one is wrong
  const body = { ratings: [{ skillId: today, rating: 3 }], feedback: "Good mirrors. Brake earlier.", nextSkillId: next, lostMinutes: 10, quiz: { skipped: false, questions: answers } };
  expect((await finish(id, student, body)).status).toBe(403);
  expect((await finish(id, await as("instructor2"), body)).status).toBe(404);
  const twice = await Promise.all([finish(id, teacher, body), finish(id, teacher, body)]);
  expect(twice.map((r) => r.status).filter((s) => s === 200).length).toBeGreaterThan(0);
  expect((await finish(id, teacher, body)).status).toBe(200); // the phone that lost the answer
  expect(await left()).toBe(before + 10);
  expect((await call("GET", `/bookings/${id}`)).body.status).toBe("COMPLETED");
  const { report } = (await call("GET", `/bookings/${id}/report`, undefined, student)).body;
  expect(report).toMatchObject({ feedback: "Good mirrors. Brake earlier.", next: kit.skills[2].name, ratings: [{ skill: kit.skills[0].name, rating: 3 }], hasSketch: false });
  expect(report.nextCardId).toBeTruthy();
  expect(report.quiz).toHaveLength(3);
  expect(await inA((tx) => tx.notification.count({ where: { schoolId: a.schoolId, type: "FEEDBACK" } }))).toBe(1);
  const progress = (await call("GET", `/students/${a.student1}/progress`, undefined, student)).body;
  expect(progress).toMatchObject({ ready: false, lessons: 1, reports: [{ bookingId: id, feedback: "Good mirrors. Brake earlier." }] });
  expect(progress.skills[0].rating).toBe(3);
  // The next lesson starts with the chosen skill, and remembers the wrong answer.
  const { id: second } = (await book(at(5, "09:00"))).body, kit2 = (await call("GET", `/bookings/${second}/kit`, undefined, teacher)).body;
  expect(kit2.todaySkillId).toBe(next);
  expect(kit2.earlierSkillIds).toEqual([today]);
  expect(kit2.questions.find((q: any) => q.id === asked[0].id).last).toBe("WRONG");
});

it("an answer that is not one of the choices, or a skill of nobody, changes nothing", async () => {
  await start();
  const { teacher, id, kit } = await lesson();
  expect((await finish(id, teacher, { ratings: [] })).status).toBe(400);
  expect((await finish(id, teacher, { ratings: [{ skillId: kit.skills[0].id, rating: 5 }] })).status).toBe(400);
  expect((await finish(id, teacher, { ratings: [{ skillId: a.student1, rating: 2 }] })).status).toBe(400);
  expect((await call("GET", `/bookings/${id}`)).body.status).toBe("CONFIRMED"); // the lesson was not half finished
  expect((await finish(id, teacher, { ratings: [{ skillId: kit.skills[0].id, rating: 2 }] })).status).toBe(200);
});

it("a lesson the office already closed can still get its report", async () => {
  await start();
  const { teacher, id, kit } = await lesson();
  await call("POST", `/bookings/${id}/complete`, {});
  const was = await left();
  expect((await finish(id, teacher, { ratings: [{ skillId: kit.skills[0].id, rating: 2 }], lostMinutes: 30 })).status).toBe(200);
  expect(await left()).toBe(was); // the office decided about lost time
  expect((await call("GET", `/bookings/${id}/report`, undefined, student)).body.report.ratings).toHaveLength(1);
});

it("a skipped quiz goes to the phone in the evening, stays optional, and can be answered once", async () => {
  await start(); await approveAll(await as("instructor1"));
  const { teacher, id, kit } = await lesson(), q = kit.questions[0];
  await finish(id, teacher, { ratings: [{ skillId: kit.skills[0].id, rating: 2 }], quiz: { skipped: true, questions: [{ id: q.id, answer: null }] } });
  const jobs = await api.app.get(Jobs).boss.findJobs<any>("reminder", { data: { bookingId: id, kind: "QUIZ" } });
  expect(jobs).toHaveLength(1);
  const hour = Number(new Date(jobs[0]!.startAfter).toLocaleString("en-AU", { timeZone: "Australia/Perth", hour: "2-digit", hourCycle: "h23" }));
  expect(hour).toBeGreaterThanOrEqual(18);
  await api.app.get(LessonMessages).remind(jobs[0]!.data);
  expect(await inA((tx) => tx.notification.count({ where: { schoolId: a.schoolId, type: "QUIZ" } }))).toBe(1);
  const read = async () => (await call("GET", `/bookings/${id}/report`, undefined, student)).body.report.quiz[0];
  expect(await read()).toMatchObject({ answer: null, right: null, explanation: null }); // no peeking
  const answer = (text: string) => call("POST", `/bookings/${id}/quiz`, { questionId: q.id, answer: text }, student);
  expect((await answer("not one of them")).status).toBe(400);
  const wrong = q.answers.find((x: any) => !x.correct).text;
  expect((await Promise.all([answer(wrong), answer(wrong)])).map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await read()).toMatchObject({ answer: wrong, right: q.answers.find((x: any) => x.correct).text });
});

it("the first reminder mentions the card until it is read", async () => {
  await start(); await approveAll(await as("instructor1")); await sell();
  const { id } = (await book(at(4, "09:00"))).body;
  await api.app.get(LessonMessages).remind({ schoolId: a.schoolId, bookingId: id, kind: "FIRST" });
  const bodies = (await inA((tx) => tx.notification.findMany({ where: { schoolId: a.schoolId, type: "REMINDER_FIRST" }, include: { user: true } }))).map((n) => [n.user.role, n.body.includes("lesson card")]);
  expect(bodies.sort()).toEqual([["INSTRUCTOR", false], ["STUDENT", true]]);
});

const segment = (marker: number, text: string) => { const b = Buffer.alloc(4); b.writeUInt16BE(0xff00 + marker, 0); b.writeUInt16BE(text.length + 2, 2); return Buffer.concat([b, Buffer.from(text)]); };
const photo = Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xe0, "JFIF"), segment(0xe1, "Exif GPS -31.9 115.8"), segment(0xfe, "comment"), segment(0xda, "scan"), Buffer.from([1, 2, 3, 0xff, 0xd9])]);
it("a sketch photo is private, has no hidden place in it, and goes with the account", async () => {
  await start();
  const { teacher, id, kit } = await lesson();
  const put = async (body: Buffer, token = teacher, type = "image/jpeg") => (await fetch(`${await api.app.getUrl()}/bookings/${id}/sketch`, { method: "PUT", headers: { "content-type": type, authorization: `Bearer ${token}` }, body: new Uint8Array(body) })).status;
  expect(await put(photo)).toBe(409); // the lesson is not finished
  await finish(id, teacher, { ratings: [{ skillId: kit.skills[0].id, rating: 2 }] });
  expect(await put(photo, student)).toBe(403);
  expect(await put(Buffer.from("<script>"))).toBe(400);
  expect(await put(Buffer.concat([photo, Buffer.alloc(3_100_000)]))).toBe(413);
  expect(await put(photo)).toBe(200);
  const seen = await call("GET", `/bookings/${id}/sketch`, undefined, student);
  expect(Buffer.from(seen.body.jpeg, "base64").equals(cleanJpeg(photo))).toBe(true);
  expect(Buffer.from(seen.body.jpeg, "base64").toString("latin1")).not.toMatch(/GPS|comment/);
  expect((await call("GET", `/bookings/${id}/sketch`, undefined, await as("student2"))).status).toBe(404);
  const { readdirSync } = await import("node:fs"), files = () => readdirSync(`${env.FILES_DIR}/${a.schoolId}`).length;
  expect(await put(photo)).toBe(200);
  expect(files()).toBe(1); // the new photo replaced the old one
  await call("POST", "/me/deletion", { password: "correct-horse-battery" }, student);
  expect(files()).toBe(0);
  expect(await inA((tx) => tx.lessonReport.findFirst({ where: { schoolId: a.schoolId } }))).toMatchObject({ feedback: null, sketchKey: null });
});
