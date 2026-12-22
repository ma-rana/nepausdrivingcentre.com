import { Content, type CardView, type QuestionView } from "@lms/shared";
import { get } from "../../../../lib/api";
import { Field, Select } from "../../../../lib/fields";
import { Form } from "../../../../lib/forms";
import { addDraftCards, addSkill, saveCard, saveQuestion, saveSkill } from "../../../../lib/office";

const STATE: Record<string, string> = { WA: "Western Australia", VIC: "Victoria" };
const Area = ({ label, name, value, hint }: { label: string; name: string; value?: string; hint?: string }) => (
  <label>{label}<textarea name={name} defaultValue={value} rows={5} required />{hint && <span className="soft">{hint}</span>}</label>
);
const Checked = ({ x }: { x: { published: boolean; checkedBy: string | null } }) => x.published
  ? <span className="soft">Approved{x.checkedBy ? ` by ${x.checkedBy}` : ""}</span> : <strong>Waiting for an instructor</strong>;

const CardForm = ({ skillId, state, card: c }: { skillId: string; state: string; card?: CardView }) => (
  <Form action={saveCard.bind(null, skillId, state)} button="Save card">
    <Field label="Goal" name="goal" value={c?.goal} max={300} />
    <Area label="Steps" name="steps" value={c?.steps.join("\n")} hint="One on each line, at most 7" />
    <Field label="Common mistake" name="commonMistake" value={c?.commonMistake} max={300} /><Field label="Safety check" name="safetyCheck" value={c?.safetyCheck} max={300} />
    <Field label={`Rule only in ${STATE[state] ?? state}`} name="note" value={c?.note} max={600} optional />
  </Form>
);
const QuestionForm = ({ skillId, state, question: q }: { skillId: string; state: string; question?: QuestionView }) => (
  <Form action={saveQuestion.bind(null, q?.id ?? null, skillId, state)} button={q ? "Save question" : "Add question"}>
    <Field label="Question" name="text" value={q?.text} max={300} /><Field label="Right answer" name="right" value={q?.answers.find((a) => a.correct)?.text} max={200} />
    <Area label="Wrong answers" name="wrong" value={q?.answers.filter((a) => !a.correct).map((a) => a.text).join("\n")} hint="One on each line, at most 3" />
    <Field label="Why" name="explanation" value={q?.explanation} max={400} />
  </Form>
);

export default async function Page({ searchParams }: { searchParams: Promise<{ skill?: string }> }) {
  const { skill: open } = await searchParams, { skills, cards, questions } = await get(Content, "/lesson-cards");
  const states = [...new Set([...cards, ...questions].map((c) => c.state))].sort();
  const skill = skills.find((s) => s.id === open);
  if (skill) return (
    <>
      <p><a href="/lesson-cards">All skills</a></p><h1>{skill.name}</h1>
      <p>A changed text is hidden from students until an instructor of that state approves it in the app.</p>
      <details className="card"><summary>Name and place in the list</summary><Form action={saveSkill.bind(null, skill.id)} button="Save skill">
        <Field label="Name" name="name" value={skill.name} max={60} /><Field label="Place in the list" name="position" type="number" value={skill.position} />
        <Select label="Used in lessons" name="active" value={skill.active ? "yes" : "no"}><option value="yes">Yes</option><option value="no">No, hide it</option></Select>
      </Form></details>
      <div className="cols">{(states.length ? states : ["WA", "VIC"]).map((state) => {
        const card = cards.find((c) => c.skillId === skill.id && c.state === state);
        return <section key={state} className="card"><h2>{STATE[state] ?? state}</h2>
          {card ? <><p><Checked x={card} /></p><p>{card.goal}</p></> : <p>No card yet.</p>}
          <details><summary>{card ? "Change the card" : "Write the card"}</summary><CardForm skillId={skill.id} state={state} card={card} /></details>
          <h3>Questions</h3>
          <ul className="plain">{questions.filter((q) => q.skillId === skill.id && q.state === state).map((q) => (
            <li key={q.id}><details><summary>{q.text} <Checked x={q} /></summary><QuestionForm skillId={skill.id} state={state} question={q} /></details></li>
          ))}</ul>
          <details><summary>Add a question</summary><QuestionForm skillId={skill.id} state={state} /></details>
        </section>;
      })}</div>
    </>
  );
  return (
    <>
      <h1>Lesson cards</h1>
      {skills.length === 0 ? <section className="card"><p>Start with a draft of 11 skills, with a card and questions for each. Students see nothing until an instructor of their state has approved it.</p>
        <Form action={addDraftCards} button="Add the draft" /></section> : (
        <section className="card"><ul className="plain">{skills.map((s) => (
          <li key={s.id}><a href={`/lesson-cards?skill=${s.id}`}>{s.name}</a>{!s.active && " (hidden)"}
            {states.map((state) => {
              const mine = [...cards, ...questions].filter((x) => x.skillId === s.id && x.state === state), waiting = mine.filter((x) => !x.published).length;
              return <span key={state} className="soft"> · {state}: {mine.length === 0 ? "empty" : waiting ? `${waiting} to approve` : "all approved"}</span>;
            })}</li>
        ))}</ul></section>
      )}
      <details className="card"><summary>Add a skill</summary><Form key={skills.length} action={addSkill.bind(null, skills.length)} button="Add skill"><Field label="Name" name="name" max={60} /></Form></details>
    </>
  );
}
