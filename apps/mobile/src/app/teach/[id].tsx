import { BookingView, LessonKit, pickQuiz, RATINGS, type Rating } from "@lms/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { getKept, Refused } from "../../lib/api";
import { CardText } from "../../lib/card";
import { Draft, emptyDraft, sendFinish } from "../../lib/drafts";
import { useMe } from "../../lib/session";
import { readDrafts, removeDraft, saveDraft } from "../../lib/store";
import { Button, Card, Choice, Input, Loading, Screen, T, useAction, useLoad } from "../../lib/ui";

const SCALE = ([1, 2, 3, 4] as const).map((r) => ({ value: String(r), label: `${r} ${RATINGS[r]}` }));

/** The lesson, parked. Everything is saved on the phone at each step, so a lost signal loses nothing. */
export default function Teach() {
  const { id } = useLocalSearchParams<{ id: string }>(), me = useMe(), { run, problem, setError } = useAction();
  const [d, setD] = useState<Draft | null>(null), [showCard, setShowCard] = useState(false), [more, setMore] = useState(false);
  const { data, error, again } = useLoad(async () => {
    const [kit, lesson] = await Promise.all([getKept(LessonKit, `/bookings/${id}/kit`), getKept(BookingView, `/bookings/${id}`)]);
    return { kit, lesson };
  }, [id]);
  useEffect(() => { void readDrafts(me.id).then((all) => setD(Draft.safeParse(all.find((x) => x.id === id)?.value).data ?? emptyDraft), () => setD(emptyDraft)); }, [id, me.id]);
  if (!data || !d) return <Loading error={error} again={again} />;
  const { kit, lesson } = data, change = (part: Partial<Draft>) => { const now = { ...d, ...part, ready: undefined }; setD(now); void saveDraft(me.id, id, now).catch(() => setError("This phone could not save your notes. Please keep this screen open.")); };
  const today = d.today ?? kit.todaySkillId, skill = kit.skills.find((s) => s.id === today), card = kit.cards.find((c) => c.skillId === today);
  const skills = kit.skills.map((s) => ({ value: s.id, label: s.name }));
  if (!skill) return <Screen><Card title="No skills yet"><T>The school has to add the skills in the owner portal first. You can still mark the lesson as done.</T></Card></Screen>;

  if (!d.startedAt) return (
    <Screen>
      <T kind="title">{lesson.student.name}</T>
      <Card><T kind="strong">Use this app only while the car is parked.</T></Card>
      <Choice label="Today's skill" options={skills} value={today} onChange={(v) => change({ today: v })} />
      {card ? <Card title="Lesson card"><T>{card.read ? "The student has read it." : "The student has not read it. Go through it together first."}</T>
        <Button quiet label={showCard ? "Hide the card" : "Show the card"} onPress={() => setShowCard(!showCard)} /></Card> : <Card><T kind="soft">There is no approved card for this skill yet.</T></Card>}
      {showCard && card && <CardText card={card} />}
      <Button label="Start" onPress={() => change({ startedAt: new Date().toISOString(), today })} />
    </Screen>
  );

  const asked = (d.asked ?? []).flatMap((q) => kit.questions.find((x) => x.id === q) ?? []);
  const pick = () => change({ asked: pickQuiz(kit.questions, skill.id, kit.earlierSkillIds), answers: {}, skipped: false });
  const swap = (old: string) => {
    const q = asked.find((x) => x.id === old)!, others = kit.questions.filter((x) => x.skillId === q.skillId && !d.asked!.includes(x.id));
    const next = others[Math.floor(Math.random() * others.length)];
    if (next) change({ asked: d.asked!.map((x) => (x === old ? next.id : x)), answers: Object.fromEntries(Object.entries(d.answers).filter(([k]) => k !== old)) });
  };
  const quizOpen = kit.questions.length > 0 && !d.skipped && (!asked.length || asked.some((q) => !d.answers[q.id]));
  const started = Date.parse(lesson.startsAt) <= Date.now();
  const finish = () => run(async () => {
    const quizIds = d.skipped ? pickQuiz(kit.questions, skill.id, kit.earlierSkillIds) : asked.map((q) => q.id);
    const body = {
      startedAt: d.startedAt, lostMinutes: Number(d.lost || 0), feedback: d.feedback, nextSkillId: d.next,
      ratings: Object.entries(d.ratings).map(([skillId, rating]) => ({ skillId, rating })),
      quiz: quizIds.length ? { skipped: d.skipped, questions: quizIds.map((q) => ({ id: q, answer: d.skipped ? null : d.answers[q]! })) } : null,
    };
    if (!Number.isInteger(body.lostMinutes) || body.lostMinutes < 0) throw new Refused(0, "MINUTES", "Write the lost minutes as a number");
    await saveDraft(me.id, id, { ...d, ready: body });
    try {
      await sendFinish(id, body);
      await removeDraft(me.id, id);
      router.replace(`/lesson/${id}`);
    } catch (e) {
      if (e instanceof Refused && e.code === "OFFLINE") return router.replace("/calendar"); // it is sent from there
      await saveDraft(me.id, id, d).catch(() => {});
      throw e;
    }
  });
  const rate = (skillId: string, name: string) => (
    <Choice key={skillId} label={name} options={SCALE} value={d.ratings[skillId] ? String(d.ratings[skillId]) : null} onChange={(v) => change({ ratings: { ...d.ratings, [skillId]: Number(v) as Rating } })} />
  );
  return (
    <Screen>
      <T kind="title">{lesson.student.name}</T>
      <Card><T kind="strong">Put the phone away while you drive.</T><T>Open it again when you are parked.</T></Card>
      <Card title={skill.name}>{card ? <Button quiet label={showCard ? "Hide the card" : "Show the card"} onPress={() => setShowCard(!showCard)} /> : <T kind="soft">There is no approved card for this skill yet.</T>}</Card>
      {showCard && card && <CardText card={card} />}
      <T kind="heading">At the end, parked</T>
      {kit.questions.length > 0 && <Card title="3 quick questions">
        {d.skipped ? <><T>Skipped. The student gets them on the phone this evening, if they want.</T><Button quiet label="Ask them now after all" onPress={pick} /></> : <>
          {!asked.length && <Button label="Pick the questions" onPress={pick} />}
          {asked.map((q) => {
            const answer = d.answers[q.id], right = q.answers.find((o) => o.correct)?.text;
            return <Card key={q.id}><Choice label={q.text} options={q.answers.map((o) => ({ value: o.text, label: o.text }))} value={answer ?? null} onChange={(v) => change({ answers: { ...d.answers, [q.id]: v } })} />
              {answer ? <><T kind="strong">{answer === right ? "Right" : `The answer is: ${right}`}</T><T kind="soft">{q.explanation}</T></> : <Button quiet label="Another question" onPress={() => swap(q.id)} />}</Card>;
          })}
          <Button quiet label="Skip the quiz" onPress={() => change({ skipped: true, asked: null, answers: {} })} /></>}
      </Card>}
      <Card title="How did it go?">
        {rate(skill.id, skill.name)}
        {more ? kit.skills.filter((s) => s.id !== skill.id).map((s) => rate(s.id, s.name)) : <Button quiet label="Rate other skills too" onPress={() => setMore(true)} />}
        <Input label="Note for the student" value={d.feedback} onChangeText={(feedback) => change({ feedback })} multiline maxLength={2000} hint="The student reads this. Do not write private details." />
      </Card>
      <Choice label="Next time" options={skills} value={d.next} onChange={(next) => change({ next })} />
      <Input label="Minutes lost because you were late" value={d.lost} onChangeText={(lost) => change({ lost })} keyboardType="number-pad" placeholder="0" hint="They go back to the student" />
      {problem}
      {!started && <T kind="soft">You can finish after the lesson has started.</T>}
      {quizOpen && <T kind="soft">Answer or skip the quiz to finish.</T>}
      <Button label="Finish the lesson" disabled={!started || quizOpen || !d.ratings[skill.id]} onPress={finish} />
    </Screen>
  );
}
