// Lesson cards, the quick quiz and driving progress. Never an official log book.
import { z } from "zod";
import { STATES } from "./people";

export const RATINGS = { 1: "Introduced", 2: "Needs help", 3: "Needs reminders", 4: "Independent" } as const;
export type Rating = keyof typeof RATINGS;
const rating = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);

// --- Skills, cards and questions. Each state has its own copy: the rules differ, and an instructor of that state approves it. ---
const line = (max: number) => z.string().trim().min(1).max(max);
export const SkillInput = z.strictObject({ name: line(60), position: z.number().int().min(0).max(999), active: z.boolean().default(true) });
export const CardInput = z.strictObject({
  skillId: z.uuid(), state: z.enum(STATES), goal: line(300), steps: z.array(line(300)).min(1).max(7), commonMistake: line(300), safetyCheck: line(300), note: z.string().trim().max(600).default(""),
});
export const QuestionInput = z.strictObject({
  skillId: z.uuid(), state: z.enum(STATES), text: line(300), right: line(200), wrong: z.array(line(200)).min(1).max(3), explanation: line(400),
}).refine((q) => new Set([q.right, ...q.wrong].map((a) => a.toLowerCase())).size === q.wrong.length + 1, { message: "Each answer must be different", path: ["wrong"] });

const checked = { state: z.string(), published: z.boolean(), checkedBy: z.string().nullable() };
export const CardView = z.object({
  id: z.uuid(), skillId: z.uuid(), goal: z.string(), steps: z.array(z.string()), commonMistake: z.string(), safetyCheck: z.string(), note: z.string(), read: z.boolean(), ...checked,
});
export type CardView = z.infer<typeof CardView>;
const Answers = z.array(z.object({ text: z.string(), correct: z.boolean() }));
export const QuestionView = z.object({ id: z.uuid(), skillId: z.uuid(), text: z.string(), answers: Answers, explanation: z.string(), ...checked });
export type QuestionView = z.infer<typeof QuestionView>;
export const SkillView = z.object({ id: z.uuid(), name: z.string(), position: z.number(), active: z.boolean() });
/** Students get published cards of their own state, and never the questions. */
export const Content = z.object({ skills: z.array(SkillView), cards: z.array(CardView), questions: z.array(QuestionView), nextCardId: z.uuid().nullable() });

// --- The quiz ---
export interface Quizzable { id: string; skillId: string; last: "RIGHT" | "WRONG" | null }
/**
 * Two questions on today's skill and one from an earlier session; in a first lesson all three are on today's skill.
 * A question answered wrongly comes first until it is right.
 */
export function pickQuiz(all: readonly Quizzable[], today: string, earlier: readonly string[], random: () => number = Math.random): string[] {
  const order = { WRONG: 0, none: 1, RIGHT: 2 } as const;
  const sorted = all.map((q) => ({ q, n: random() })).sort((a, b) => order[a.q.last ?? "none"] - order[b.q.last ?? "none"] || a.n - b.n).map(({ q }) => q);
  const mine = sorted.filter((q) => q.skillId === today), old = sorted.filter((q) => q.skillId !== today && earlier.includes(q.skillId));
  const third = old[0];
  const picked = third ? [...mine.slice(0, 2), third] : mine.slice(0, 3);
  // Too few questions on one side: the other fills the gap.
  for (const q of [...mine, ...old]) if (picked.length < 3 && !picked.includes(q)) picked.push(q);
  return picked.map((q) => q.id);
}

// --- One lesson ---
/** Everything the instructor needs, loaded before driving, so that the end of the lesson works without a signal. */
export const LessonKit = z.object({
  sketches: z.boolean().default(true), // the school may save photos of drawings
  skills: z.array(z.object({ id: z.uuid(), name: z.string(), rating: rating.nullable() })), todaySkillId: z.uuid().nullable(), earlierSkillIds: z.array(z.uuid()),
  cards: z.array(CardView), questions: z.array(z.object({ id: z.uuid(), skillId: z.uuid(), text: z.string(), answers: Answers, explanation: z.string(), last: z.enum(["RIGHT", "WRONG"]).nullable() })),
});
export type LessonKit = z.infer<typeof LessonKit>;
export const FinishInput = z.strictObject({
  startedAt: z.iso.datetime(), lostMinutes: z.number().int().min(0).max(600).default(0),
  ratings: z.array(z.strictObject({ skillId: z.uuid(), rating })).min(1).max(30), feedback: z.string().trim().max(2000).default(""), nextSkillId: z.uuid().nullable().default(null),
  /** null = there were no questions. Skipped = the student gets them on the phone that evening. */
  quiz: z.strictObject({ skipped: z.boolean(), questions: z.array(z.strictObject({ id: z.uuid(), answer: z.string().max(200).nullable() })).min(1).max(3) }).nullable().default(null),
})
  .refine((f) => new Set(f.ratings.map((r) => r.skillId)).size === f.ratings.length, { message: "A skill can be rated once", path: ["ratings"] })
  .refine((f) => !f.quiz || (new Set(f.quiz.questions.map((q) => q.id)).size === f.quiz.questions.length && f.quiz.questions.every((q) => (q.answer === null) === f.quiz!.skipped)), { message: "Answer every question, or skip the quiz", path: ["quiz"] });

export const ReportView = z.object({
  feedback: z.string().nullable(), next: z.string().nullable(), nextCardId: z.uuid().nullable(), hasSketch: z.boolean(), sketches: z.boolean().default(true),
  ratings: z.array(z.object({ skill: z.string(), rating })),
  /** `right` and `explanation` stay hidden until the question is answered. */
  quiz: z.array(z.object({ id: z.uuid(), text: z.string(), options: z.array(z.string()), answer: z.string().nullable(), right: z.string().nullable(), explanation: z.string().nullable() })),
});
/** null = no feedback was written for this lesson. */
export const ReportAnswer = z.object({ report: ReportView.nullable() });
export const QuizAnswerInput = z.strictObject({ questionId: z.uuid(), answer: z.string().min(1).max(200) });
export const SketchView = z.object({ jpeg: z.string() });
export const SKETCH_MAX_BYTES = 3_000_000;

export const Progress = z.object({
  skills: z.array(z.object({ id: z.uuid(), name: z.string(), rating: rating.nullable(), ratedOn: z.string().nullable() })),
  /** Every skill is rated independent. It is the instructors' opinion and no promise about the test. */
  ready: z.boolean(), lessons: z.number(),
  reports: z.array(z.object({ bookingId: z.uuid(), date: z.string(), feedback: z.string().nullable(), next: z.string().nullable() })),
  logBook: z.object({ wording: z.string(), requiredHours: z.number(), nightHours: z.number() }).nullable(),
});
export type Progress = z.infer<typeof Progress>;
