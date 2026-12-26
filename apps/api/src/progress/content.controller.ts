import { readFileSync } from "node:fs";
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from "@nestjs/common";
import { CardInput, Content, Created, Ok, QuestionInput, SkillInput, STATES } from "@lms/shared";
import { Allow, Who, type Principal } from "../auth/access";
import { Database, type Tx } from "../core/database";
import { AppError, notFound, parse } from "../core/errors";
import { writeAudit } from "../core/records";
import { actor, idFrom } from "../people/common";
import { featuresOff, requireFeature } from "../school/features";
import { cardState, checkers, nextCard, showCard, showQuestion } from "./content";

interface Starter { skill: string; goal: string; steps: string[]; commonMistake: string; safetyCheck: string; notes: Record<string, string>; questions: { text: string; right: string; wrong: string[]; why: string; states: string[] }[] }

@Controller()
export class ContentController {
  constructor(@Inject(Database) private readonly db: Database) {}

  @Allow("cards.view") @Get("lesson-cards")
  async list(@Who() who: Principal) {
    const { schoolId, userId, role } = who;
    return Content.parse(await this.db.inSchool(schoolId, async (tx) => {
      const off = await featuresOff(tx, schoolId);
      const person = { where: { schoolId, userId }, include: { branch: { select: { state: true } } } };
      const student = role === "STUDENT" ? await tx.student.findFirstOrThrow(person) : null;
      const state = role === "OWNER" ? null : (student ?? (await tx.instructor.findFirstOrThrow(person))).branch.state;
      const only = student ? { publishedAt: { not: null } } : {}, hidden = role === "OWNER" ? {} : { active: true };
      const skills = await tx.skill.findMany({ where: { schoolId, ...hidden }, orderBy: [{ position: "asc" }, { id: "asc" }] });
      const cards = (await tx.lessonCard.findMany({ where: { schoolId, skill: hidden, ...only }, orderBy: { id: "asc" } })).filter((c) => !state || cardState(c) === state);
      const questions = student ? [] : await tx.question.findMany({ where: { schoolId, skill: hidden, ...(state ? { states: { has: state } } : {}) }, orderBy: { id: "asc" } });
      const reads = student ? new Set((await tx.lessonCardRead.findMany({ where: { schoolId, studentId: student.id } })).map((r) => r.cardId)) : null;
      const names = student ? new Map<string, string>() : await checkers(tx, schoolId, [...cards, ...questions]);
      return { skills, cards: off.has("LESSON_CARDS") ? [] : cards.map((c) => showCard(c, names, reads?.has(c.id))), questions: off.has("SESSION_QUIZ") ? [] : questions.map((q) => showQuestion(q, names)), nextCardId: student && !off.has("LESSON_CARDS") ? (await nextCard(tx, schoolId, student))?.id ?? null : null };
    }));
  }

  /** The draft skills, cards and questions. Students see none of them until an instructor has approved each one. */
  @Allow("cards.manage") @Post("lesson-cards/starter") @HttpCode(200)
  async starter(@Who() who: Principal) {
    const { schoolId } = who, draft = JSON.parse(readFileSync(new URL("../../content/starter-cards.json", import.meta.url), "utf8")) as Starter[];
    await this.db.inSchool(schoolId, async (tx) => {
      await requireFeature(tx, schoolId, "LESSON_CARDS");
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cards:${schoolId}`}, 0))`;
      if (await tx.skill.count({ where: { schoolId } })) throw new AppError(409, "ALREADY_THERE", "There are already skills. The draft is only for an empty list.");
      const used = new Set((await tx.branch.findMany({ where: { schoolId, status: "ACTIVE" }, select: { state: true } })).map((b) => b.state));
      const states = STATES.filter((s) => used.has(s));
      if (!states.length) throw new AppError(409, "NO_BRANCH", "Add a branch first");
      const skills = await tx.skill.createManyAndReturn({ data: draft.map((d, position) => ({ schoolId, name: d.skill, position })) });
      const idOf = new Map(skills.map((s) => [s.name, s.id]));
      await tx.lessonCard.createMany({ data: draft.flatMap((d) => states.map((state) => ({
        schoolId, skillId: idOf.get(d.skill)!, goal: d.goal, steps: d.steps, commonMistake: d.commonMistake, safetyCheck: d.safetyCheck, stateNotes: { [state]: d.notes[state] ?? "" },
      }))) });
      await tx.question.createMany({ data: draft.flatMap((d) => d.questions.flatMap((q) => states.filter((s) => q.states.includes(s)).map((state) => ({
        schoolId, skillId: idOf.get(d.skill)!, states: [state], text: q.text, explanation: q.why, answers: [{ text: q.right, correct: true }, ...q.wrong.map((text) => ({ text, correct: false }))],
      })))) });
      await writeAudit(tx, { schoolId, actor: actor(who), action: "cards.draft_added", recordType: "school", recordId: schoolId, after: { skills: skills.length, states } });
    });
    return Ok.parse({ ok: true });
  }

  @Allow("cards.manage") @Post("skills")
  async addSkill(@Who() who: Principal, @Body() body: unknown) {
    const data = parse(SkillInput, body), { schoolId } = who;
    return Created.parse(await this.db.inSchool(schoolId, async (tx) => {
      const skill = await tx.skill.create({ data: { ...data, schoolId } });
      await writeAudit(tx, { schoolId, actor: actor(who), action: "skill.added", recordType: "skill", recordId: skill.id, after: data });
      return skill;
    }));
  }
  /** A skill that was used is hidden and never deleted. */
  @Allow("cards.manage") @Put("skills/:id")
  async saveSkill(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const data = parse(SkillInput, body), { schoolId } = who, id = idFrom(param);
    await this.db.inSchool(schoolId, async (tx) => {
      const was = await tx.skill.findFirst({ where: { schoolId, id }, select: { name: true, position: true, active: true } });
      if (!was) throw notFound();
      await tx.skill.updateMany({ where: { schoolId, id }, data });
      await writeAudit(tx, { schoolId, actor: actor(who), action: "skill.changed", recordType: "skill", recordId: id, before: was, after: data });
    });
    return Ok.parse({ ok: true });
  }

  /** One card for each skill and state. A changed card is hidden from students until an instructor approves it again. */
  @Allow("cards.manage") @Post("lesson-cards")
  async saveCard(@Who() who: Principal, @Body() body: unknown) {
    const { state, note, skillId, ...text } = parse(CardInput, body), { schoolId } = who;
    return Created.parse(await this.db.inSchool(schoolId, async (tx) => {
      await requireFeature(tx, schoolId, "LESSON_CARDS");
      await this.skill(tx, schoolId, skillId);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cards:${schoolId}`}, 0))`;
      const was = (await tx.lessonCard.findMany({ where: { schoolId, skillId } })).find((c) => cardState(c) === state);
      const data = { ...text, stateNotes: { [state]: note }, publishedAt: null, checkedById: null };
      if (was) {
        await tx.lessonCard.updateMany({ where: { schoolId, id: was.id }, data });
        await tx.lessonCardRead.deleteMany({ where: { schoolId, cardId: was.id } }); // it is a new text to read
      }
      const id = was?.id ?? (await tx.lessonCard.create({ data: { ...data, schoolId, skillId } })).id;
      await writeAudit(tx, { schoolId, actor: actor(who), action: was ? "card.changed" : "card.added", recordType: "card", recordId: id, after: { state } });
      return { id };
    }));
  }
  @Allow("cards.manage") @Post("questions")
  async addQuestion(@Who() who: Principal, @Body() body: unknown) {
    const { schoolId } = who, input = parse(QuestionInput, body);
    return Created.parse(await this.db.inSchool(schoolId, async (tx) => {
      await requireFeature(tx, schoolId, "SESSION_QUIZ");
      await this.skill(tx, schoolId, input.skillId);
      const q = await tx.question.create({ data: { schoolId, ...this.question(input) } });
      await writeAudit(tx, { schoolId, actor: actor(who), action: "question.added", recordType: "question", recordId: q.id, after: { state: input.state } });
      return q;
    }));
  }
  @Allow("cards.manage") @Put("questions/:id")
  async saveQuestion(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const { schoolId } = who, input = parse(QuestionInput, body), id = idFrom(param);
    await this.db.inSchool(schoolId, async (tx) => {
      const { count } = await tx.question.updateMany({ where: { schoolId, id }, data: this.question(input) });
      if (!count) throw notFound();
      await requireFeature(tx, schoolId, "SESSION_QUIZ"); // refused: the change above is undone
      await this.skill(tx, schoolId, input.skillId);
      await writeAudit(tx, { schoolId, actor: actor(who), action: "question.changed", recordType: "question", recordId: id, after: { state: input.state } });
    });
    return Ok.parse({ ok: true });
  }
  private question({ state, right, wrong, ...q }: ReturnType<typeof QuestionInput.parse>) {
    return { ...q, states: [state], answers: [{ text: right, correct: true }, ...wrong.map((text) => ({ text, correct: false }))], publishedAt: null, checkedById: null };
  }
  private async skill(tx: Tx, schoolId: string, id: string) {
    if (!(await tx.skill.findFirst({ where: { schoolId, id } }))) throw new AppError(400, "SKILL_NOT_FOUND", "Choose a skill");
  }

  // --- Only an instructor of that state approves, and the system keeps who did ---
  @Allow("cards.check") @Post("lesson-cards/:id/check") @HttpCode(200)
  async checkCard(@Who() who: Principal, @Param("id") param: string) {
    return this.approve(who, "card", async (tx, state) => {
      const card = await tx.lessonCard.findFirst({ where: { schoolId: who.schoolId, id: idFrom(param) } });
      if (!card || cardState(card) !== state) throw notFound();
      if (card.publishedAt) return null;
      await tx.lessonCard.updateMany({ where: { schoolId: who.schoolId, id: card.id, updatedAt: card.updatedAt }, data: { publishedAt: new Date(), checkedById: who.userId } });
      return card.id;
    });
  }
  @Allow("cards.check") @Post("questions/:id/check") @HttpCode(200)
  async checkQuestion(@Who() who: Principal, @Param("id") param: string) {
    return this.approve(who, "question", async (tx, state) => {
      const { count } = await tx.question.updateMany({ where: { schoolId: who.schoolId, id: idFrom(param), states: { has: state }, publishedAt: null }, data: { publishedAt: new Date(), checkedById: who.userId } });
      if (count) return param;
      if (!(await tx.question.findFirst({ where: { schoolId: who.schoolId, id: param, states: { has: state } } }))) throw notFound();
      return null;
    });
  }
  private async approve(who: Principal, recordType: string, work: (tx: Tx, state: string) => Promise<string | null>) {
    const { schoolId } = who;
    await this.db.inSchool(schoolId, async (tx) => {
      const { branch } = await tx.instructor.findFirstOrThrow({ where: { schoolId, userId: who.userId }, include: { branch: true } });
      const id = await work(tx, branch.state);
      await requireFeature(tx, schoolId, recordType === "question" ? "SESSION_QUIZ" : "LESSON_CARDS");
      if (id) await writeAudit(tx, { schoolId, actor: actor(who), action: `${recordType}.approved`, recordType, recordId: id, after: { state: branch.state } });
    });
    return Ok.parse({ ok: true });
  }

  @Allow("cards.read") @Post("lesson-cards/:id/read") @HttpCode(200)
  async read(@Who() { schoolId, userId }: Principal, @Param("id") param: string) {
    await this.db.inSchool(schoolId, async (tx) => {
      const student = await tx.student.findFirstOrThrow({ where: { schoolId, userId }, include: { branch: true } });
      const card = await tx.lessonCard.findFirst({ where: { schoolId, id: idFrom(param), publishedAt: { not: null } } });
      if (!card || cardState(card) !== student.branch.state) throw notFound();
      await requireFeature(tx, schoolId, "LESSON_CARDS");
      await tx.lessonCardRead.createMany({ data: { schoolId, cardId: card.id, studentId: student.id }, skipDuplicates: true });
    });
    return Ok.parse({ ok: true });
  }
}
