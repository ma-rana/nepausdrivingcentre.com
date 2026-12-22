import type { Tx } from "../core/database";
import type { Prisma } from "../generated/prisma/client";

export interface Asked { text: string; answers: { text: string; correct: boolean }[]; explanation: string }

/** Names of the instructors who approved. A deleted account keeps the approval, without the name. */
export async function checkers(tx: Tx, schoolId: string, rows: { checkedById: string | null }[]): Promise<Map<string, string>> {
  const ids = [...new Set(rows.flatMap((r) => r.checkedById ?? []))];
  return new Map((await tx.user.findMany({ where: { schoolId, id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
}
type Card = Prisma.LessonCardGetPayload<object>;
type Question = Prisma.QuestionGetPayload<object>;
/** A card belongs to one state: the only key of its notes. */
export const cardState = (c: Card) => Object.keys(c.stateNotes as object)[0] ?? "";
export const showCard = (c: Card, names: Map<string, string>, read = false) => ({
  ...c, state: cardState(c), note: Object.values(c.stateNotes as Record<string, string>)[0] ?? "", published: !!c.publishedAt, checkedBy: names.get(c.checkedById ?? "") ?? null, read,
});
export const showQuestion = (q: Question, names: Map<string, string>) => ({
  ...q, state: q.states[0] ?? "", answers: q.answers as unknown as Asked["answers"], published: !!q.publishedAt, checkedBy: names.get(q.checkedById ?? "") ?? null,
});
export const publishedCards = async (tx: Tx, schoolId: string, state: string) =>
  (await tx.lessonCard.findMany({ where: { schoolId, publishedAt: { not: null }, skill: { active: true } }, include: { skill: true }, orderBy: { skill: { position: "asc" } } })).filter((c) => cardState(c) === state);

/** The latest rating of each skill, newest lesson first. */
export async function latestRatings(tx: Tx, schoolId: string, studentId: string) {
  const rows = await tx.skillRating.findMany({
    where: { schoolId, report: { booking: { studentId } } }, include: { report: { select: { booking: { select: { startsAt: true } } } } }, orderBy: { report: { booking: { startsAt: "desc" } } },
  });
  const latest = new Map<string, { rating: number; at: Date }>();
  for (const r of rows) if (!latest.has(r.skillId)) latest.set(r.skillId, { rating: r.rating, at: r.report.booking.startsAt });
  return latest;
}
/** What the last instructor chose, otherwise the first skill that is not independent yet. */
export async function nextSkill(tx: Tx, schoolId: string, studentId: string): Promise<string | null> {
  const last = await tx.lessonReport.findFirst({ where: { schoolId, finishedAt: { not: null }, booking: { studentId } }, orderBy: { booking: { startsAt: "desc" } }, include: { nextSkill: true } });
  if (last?.nextSkill?.active) return last.nextSkill.id;
  const [skills, ratings] = [await tx.skill.findMany({ where: { schoolId, active: true }, orderBy: { position: "asc" } }), await latestRatings(tx, schoolId, studentId)];
  return (skills.find((s) => (ratings.get(s.id)?.rating ?? 0) < 4) ?? skills[0])?.id ?? null;
}
/** The published card to read before the next lesson. */
export async function nextCard(tx: Tx, schoolId: string, student: { id: string; branch: { state: string } }) {
  const skillId = await nextSkill(tx, schoolId, student.id);
  const card = skillId ? (await publishedCards(tx, schoolId, student.branch.state)).find((c) => c.skillId === skillId) : undefined;
  if (!card) return null;
  return { id: card.id, read: !!(await tx.lessonCardRead.findFirst({ where: { schoolId, cardId: card.id, studentId: student.id } })) };
}
/** The same list in another order, so the right answer is not always in the same place. */
export function mix<T>(list: readonly T[]): T[] {
  return list.map((v) => ({ v, n: Math.random() })).sort((a, b) => a.n - b.n).map(({ v }) => v);
}
