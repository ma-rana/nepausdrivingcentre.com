import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Req } from "@nestjs/common";
import { branchToday, FinishInput, LessonKit, Ok, Progress, QuizAnswerInput, ReportAnswer, SketchView } from "@lms/shared";
import type { Request } from "express";
import type { z } from "zod";
import { Allow, Who, type Principal } from "../auth/access";
import { bookingReach, Bookings } from "../booking/bookings.service";
import { lockStudent } from "../booking/credits";
import { LessonMessages, type Lesson } from "../booking/messages";
import { Database, type Tx } from "../core/database";
import { AppError, notFound, parse } from "../core/errors";
import { writeAudit } from "../core/records";
import type { Prisma } from "../generated/prisma/client";
import { actor, idFrom, studentReach, toDate } from "../people/common";
import { type Asked, checkers, latestRatings, mix, nextCard, nextSkill, publishedCards, showCard } from "./content";
import { featuresOff, requireFeature } from "../school/features";
import { Sketches } from "./sketches";

type Finish = z.output<typeof FinishInput>;

@Controller()
export class ProgressController {
  constructor(
    @Inject(Database) private readonly db: Database, @Inject(Bookings) private readonly bookings: Bookings,
    @Inject(LessonMessages) private readonly messages: LessonMessages, @Inject(Sketches) private readonly sketches: Sketches,
  ) {}

  @Allow("progress.write") @Get("bookings/:id/kit")
  async kit(@Who() who: Principal, @Param("id") param: string) {
    const { schoolId } = who;
    return LessonKit.parse(await this.db.inSchool(schoolId, async (tx) => {
      const { studentId, branch } = await this.lesson(tx, who, param), off = await featuresOff(tx, schoolId);
      const skills = await tx.skill.findMany({ where: { schoolId, active: true }, orderBy: [{ position: "asc" }, { id: "asc" }] });
      const ratings = await latestRatings(tx, schoolId, studentId), cards = await publishedCards(tx, schoolId, branch.state);
      const reads = new Set((await tx.lessonCardRead.findMany({ where: { schoolId, studentId } })).map((r) => r.cardId));
      const last = new Map<string, "RIGHT" | "WRONG">();
      for (const a of await tx.sessionQuizAnswer.findMany({ where: { schoolId, correct: { not: null }, quiz: { report: { booking: { studentId } } } }, orderBy: { updatedAt: "desc" } })) {
        if (!last.has(a.questionId)) last.set(a.questionId, a.correct ? "RIGHT" : "WRONG");
      }
      const questions = await tx.question.findMany({ where: { schoolId, publishedAt: { not: null }, states: { has: branch.state }, skill: { active: true } }, orderBy: { id: "asc" } });
      const names = await checkers(tx, schoolId, cards);
      return {
        skills: skills.map((s) => ({ ...s, rating: ratings.get(s.id)?.rating ?? null })), todaySkillId: await nextSkill(tx, schoolId, studentId), earlierSkillIds: [...ratings.keys()],
        cards: off.has("LESSON_CARDS") ? [] : cards.map((c) => showCard(c, names, reads.has(c.id))), sketches: !off.has("SKETCH_PHOTOS"), questions: off.has("SESSION_QUIZ") ? [] : questions.map((q) => ({ ...q, answers: mix(q.answers as unknown as Asked["answers"]), last: last.get(q.id) ?? null })),
      };
    }));
  }

  /** The report, the quiz and the finished lesson are one step. Sent twice, by a phone that lost the answer, it counts once. */
  @Allow("progress.write") @Post("bookings/:id/finish") @HttpCode(200)
  async finish(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const input = parse(FinishInput, body), { schoolId } = who;
    const now = await this.db.inSchool(schoolId, (tx) => this.lesson(tx, who, param));
    if (now.lessonReport) return Ok.parse({ ok: true });
    if (now.status !== "COMPLETED") await this.bookings.complete(who, param, input.lostMinutes, (tx, b) => this.write(tx, who, b, input));
    else await this.db.inSchool(schoolId, async (tx) => { // the office closed the lesson first
      await lockStudent(tx, schoolId, now.studentId);
      const lesson = await this.lesson(tx, who, param);
      if (!lesson.lessonReport) await this.write(tx, who, lesson, input);
    });
    return Ok.parse({ ok: true });
  }
  private async write(tx: Tx, who: Principal, b: Lesson & { branch: { state: string; timeZone: string } }, f: Finish): Promise<void> {
    const { schoolId } = who, ids = [...new Set([...f.ratings.map((r) => r.skillId), ...(f.nextSkillId ? [f.nextSkillId] : [])])];
    if ((await tx.skill.count({ where: { schoolId, id: { in: ids } } })) !== ids.length) throw new AppError(400, "SKILL_NOT_FOUND", "One of the skills does not exist any more. Please open the lesson again.");
    const now = new Date(), started = new Date(f.startedAt);
    const report = await tx.lessonReport.create({ data: {
      schoolId, bookingId: b.id, startedAt: started < now ? started : now, finishedAt: now, feedback: f.feedback || null, nextSkillId: f.nextSkillId,
      skillRatings: { createMany: { data: f.ratings.map((r) => ({ ...r })) } },
    } });
    // Switched off during the lesson: the report is still saved, only without the quiz.
    if (f.quiz && !(await featuresOff(tx, schoolId)).has("SESSION_QUIZ")) {
      // A question may have been changed or hidden during the lesson. It was asked, so it is kept as it is now.
      const found = await tx.question.findMany({ where: { schoolId, id: { in: f.quiz.questions.map((q) => q.id) }, states: { has: b.branch.state } } });
      if (found.length !== f.quiz.questions.length) throw new AppError(400, "QUESTION_NOT_FOUND", "One of the questions does not exist any more. Please open the lesson again.");
      const quiz = await tx.sessionQuiz.create({ data: { schoolId, reportId: report.id, skippedAt: f.quiz.skipped ? now : null } });
      await tx.sessionQuizAnswer.createMany({ data: f.quiz.questions.map(({ id, answer }) => {
        const { text, answers, explanation } = found.find((q) => q.id === id)!, asked = { text, answers: answers as unknown as Asked["answers"], explanation };
        return { schoolId, quizId: quiz.id, questionId: id, asked, answer, correct: answer === null ? null : asked.answers.some((a) => a.correct && a.text === answer) };
      }) });
      if (f.quiz.skipped) await this.messages.planQuiz(tx, b, b.branch.timeZone);
    }
    await this.messages.feedback(tx, b);
    await writeAudit(tx, { schoolId, actor: actor(who), action: "lesson.report", recordType: "booking", recordId: b.id, after: { skills: f.ratings.length, quiz: f.quiz ? (f.quiz.skipped ? "skipped" : "done") : "none" } });
  }

  @Allow("bookings.view") @Get("bookings/:id/report")
  async report(@Who() who: Principal, @Param("id") param: string) {
    const { schoolId } = who;
    return ReportAnswer.parse(await this.db.inSchool(schoolId, async (tx) => {
      const b = await this.lesson(tx, who, param), off = await featuresOff(tx, schoolId);
      if (!b.lessonReport) return { report: null };
      const r = await tx.lessonReport.findFirstOrThrow({ where: { schoolId, id: b.lessonReport.id }, include: {
        nextSkill: true, skillRatings: { include: { skill: true }, orderBy: { skill: { position: "asc" } } }, sessionQuiz: { include: { sessionQuizAnswers: { orderBy: { id: "asc" } } } },
      } });
      const card = r.nextSkillId && !off.has("LESSON_CARDS") ? (await publishedCards(tx, schoolId, b.branch.state)).find((c) => c.skillId === r.nextSkillId) : null;
      return { report: {
        feedback: r.feedback, next: r.nextSkill?.name ?? null, nextCardId: card?.id ?? null, hasSketch: !!r.sketchKey && !off.has("SKETCH_PHOTOS"), sketches: !off.has("SKETCH_PHOTOS"), ratings: r.skillRatings.map((s) => ({ skill: s.skill.name, rating: s.rating })),
        quiz: (off.has("SESSION_QUIZ") ? [] : r.sessionQuiz?.sessionQuizAnswers ?? []).map((a) => {
          const asked = a.asked as unknown as Asked, open = a.answer === null;
          return { id: a.questionId, text: asked.text, options: mix(asked.answers.map((o) => o.text)), answer: a.answer, right: open ? null : asked.answers.find((o) => o.correct)!.text, explanation: open ? null : asked.explanation };
        }),
      } };
    }));
  }

  /** A skipped quiz, answered at home. Each question can be answered once. */
  @Allow("quiz.answer") @Post("bookings/:id/quiz") @HttpCode(200)
  async answer(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const { questionId, answer } = parse(QuizAnswerInput, body), { schoolId } = who;
    await this.db.inSchool(schoolId, async (tx) => {
      await requireFeature(tx, schoolId, "SESSION_QUIZ");
      const b = await this.lesson(tx, who, param);
      const row = await tx.sessionQuizAnswer.findFirst({ where: { schoolId, questionId, quiz: { skippedAt: { not: null }, report: { bookingId: b.id } } } });
      if (!row) throw notFound();
      const option = (row.asked as unknown as Asked).answers.find((a) => a.text === answer);
      if (!option) throw new AppError(400, "INVALID_INPUT", "Choose one of the answers");
      const { count } = await tx.sessionQuizAnswer.updateMany({ where: { schoolId, id: row.id, answer: null }, data: { answer, correct: option.correct } });
      if (!count) throw new AppError(409, "ALREADY_ANSWERED", "You have already answered this question");
    });
    return Ok.parse({ ok: true });
  }

  @Allow("progress.write") @Put("bookings/:id/sketch")
  async addSketch(@Who() who: Principal, @Param("id") param: string, @Req() req: Request) {
    const { schoolId } = who;
    const { lessonReport: report, id } = await this.db.inSchool(schoolId, async (tx) => { const b = await this.lesson(tx, who, param); await requireFeature(tx, schoolId, "SKETCH_PHOTOS"); return b; });
    if (!report) throw new AppError(409, "FINISH_FIRST", "Finish the lesson first");
    if (!req.is("image/jpeg")) throw new AppError(400, "NOT_A_PHOTO", "Please choose a JPEG photo");
    const key = await this.sketches.save(schoolId, await this.sketches.receive(req));
    try {
      await this.db.inSchool(schoolId, async (tx) => {
        await tx.lessonReport.updateMany({ where: { schoolId, id: report.id }, data: { sketchKey: key } });
        await writeAudit(tx, { schoolId, actor: actor(who), action: "lesson.sketch", recordType: "booking", recordId: id });
      });
    } catch (e) {
      await this.sketches.remove(schoolId, key);
      throw e;
    }
    if (report.sketchKey) await this.sketches.remove(schoolId, report.sketchKey);
    return Ok.parse({ ok: true });
  }
  @Allow("bookings.view") @Get("bookings/:id/sketch")
  async sketch(@Who() who: Principal, @Param("id") param: string) {
    const { lessonReport } = await this.db.inSchool(who.schoolId, async (tx) => { const b = await this.lesson(tx, who, param); await requireFeature(tx, who.schoolId, "SKETCH_PHOTOS"); return b; });
    if (!lessonReport?.sketchKey) throw notFound();
    const file = await this.sketches.read(who.schoolId, lessonReport.sketchKey).catch(() => { throw notFound(); });
    return SketchView.parse({ jpeg: file.toString("base64") });
  }

  @Allow("students.view") @Get("students/:id/progress")
  async progress(@Who() who: Principal, @Param("id") param: string) {
    const { schoolId } = who;
    return Progress.parse(await this.db.inSchool(schoolId, async (tx) => {
      const student = await tx.student.findFirst({ where: { AND: [studentReach(who), { id: idFrom(param) }] }, include: { branch: true } });
      if (!student) throw notFound();
      const { timeZone } = student.branch, ratings = await latestRatings(tx, schoolId, student.id);
      const skills = (await tx.skill.findMany({ where: { schoolId, active: true }, orderBy: [{ position: "asc" }, { id: "asc" }] }))
        .map((s) => { const r = ratings.get(s.id); return { ...s, rating: r?.rating ?? null, ratedOn: r ? branchToday(timeZone, r.at) : null }; });
      const reports = await tx.lessonReport.findMany({ where: { schoolId, booking: { studentId: student.id } }, include: { booking: true, nextSkill: true }, orderBy: { booking: { startsAt: "desc" } }, take: 50 });
      const rule = await tx.learnerRule.findFirst({ where: { schoolId, branchId: student.branchId, effectiveFrom: { lte: toDate(branchToday(timeZone)) } }, orderBy: { effectiveFrom: "desc" } });
      return {
        skills, ready: skills.length > 0 && skills.every((s) => s.rating === 4), lessons: await tx.booking.count({ where: { schoolId, studentId: student.id, status: "COMPLETED", type: "LESSON" } }),
        reports: reports.map((r) => ({ bookingId: r.bookingId, date: branchToday(timeZone, r.booking.startsAt), feedback: r.feedback, next: r.nextSkill?.name ?? null })),
        logBook: rule && { wording: rule.logBookWording, requiredHours: rule.requiredHours, nightHours: rule.nightHours },
      };
    }));
  }

  private async lesson(tx: Tx, who: Principal, param: string) {
    const include = { branch: true, lessonReport: true } satisfies Prisma.BookingInclude;
    const b = await tx.booking.findFirst({ where: { AND: [bookingReach(who), { id: idFrom(param), type: "LESSON" }] }, include });
    if (!b) throw notFound();
    return b;
  }
}
