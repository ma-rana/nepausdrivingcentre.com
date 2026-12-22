import { Content, Ok } from "@lms/shared";
import { useState } from "react";
import { api, get } from "../lib/api";
import { CardText } from "../lib/card";
import { Button, Card, Loading, Screen, T, useAction, useLoad } from "../lib/ui";

/** One skill at a time. The office corrects a text, and then it comes back here. */
export default function CheckCards() {
  const { run, problem } = useAction(), [skill, setSkill] = useState<string | null>(null);
  const { data, error, again } = useLoad(() => get(Content, "/lesson-cards"), []);
  if (!data) return <Loading error={error} again={again} />;
  const waiting = (id: string) => [...data.cards, ...data.questions].filter((x) => x.skillId === id && !x.published).length;
  const approve = (kind: "lesson-cards" | "questions", id: string) => run(async () => { await api(Ok, "POST", `/${kind}/${id}/check`, {}); await again(); });
  const open = data.skills.find((s) => s.id === skill);
  if (!open) return (
    <Screen refresh={again}>
      <Card><T>Students see a text only after you approve it. Check that it matches your state's rules and how you teach. If something is wrong, do not approve it: tell the school, and they correct it.</T></Card>
      {data.skills.length === 0 && <Card><T>The school has not added any cards yet.</T></Card>}
      {data.skills.map((s) => <Button key={s.id} quiet label={`${s.name}: ${waiting(s.id) ? `${waiting(s.id)} to check` : "all approved"}`} onPress={() => setSkill(s.id)} />)}
    </Screen>
  );
  return (
    <Screen refresh={again}>
      <Button quiet label="All skills" onPress={() => setSkill(null)} />
      <T kind="title">{open.name}</T>
      {problem}
      {data.cards.filter((c) => c.skillId === skill).map((c) => (
        <Card key={c.id}><CardText card={c} />{c.published ? <T kind="soft">Approved{c.checkedBy ? ` by ${c.checkedBy}` : ""}</T> : <Button label="Approve this card" onPress={() => approve("lesson-cards", c.id)} />}</Card>
      ))}
      <T kind="heading">Questions</T>
      {data.questions.filter((q) => q.skillId === skill).map((q) => (
        <Card key={q.id}><T kind="strong">{q.text}</T>{q.answers.map((o) => <T key={o.text}>{o.correct ? "Right: " : "Wrong: "}{o.text}</T>)}<T kind="soft">{q.explanation}</T>
          {q.published ? <T kind="soft">Approved{q.checkedBy ? ` by ${q.checkedBy}` : ""}</T> : <Button label="Approve this question" onPress={() => approve("questions", q.id)} />}</Card>
      ))}
    </Screen>
  );
}
