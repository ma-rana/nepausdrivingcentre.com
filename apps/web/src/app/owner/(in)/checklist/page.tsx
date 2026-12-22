import { ChecklistView } from "@lms/shared";
import { get } from "../../../../lib/api";
import { Field, showDate } from "../../../../lib/fields";
import { Form } from "../../../../lib/forms";
import { answerChecklist } from "../../../../lib/office";

const STATUS = { NOT_STARTED: "Not started", IN_PROGRESS: "In progress", READY_TO_CHECK: "Ready to check", DONE: "Done" } as const;

export default async function Page() {
  const { items } = await get(ChecklistView, "/checklist");
  const list = (side: "TOP_SOLVES" | "SCHOOL") => items.filter((i) => i.side === side).map((i) => (
    <li key={i.id}>
      <strong>{i.title}</strong>: {i.side === "SCHOOL" && i.status === "READY_TO_CHECK" ? "Sent, Top Solves is checking" : STATUS[i.status]}
      {i.status !== "DONE" && i.plannedFor && <span className="soft"> (planned {showDate(i.plannedFor)})</span>}
      {i.approvedOn && <span className="soft"> ({showDate(i.approvedOn)})</span>}
      {i.schoolNote && <p className="soft">Your note: {i.schoolNote}</p>}
      {i.side === "TOP_SOLVES" && i.status === "READY_TO_CHECK" && <>
        <Form action={answerChecklist.bind(null, i.id, "DONE")} button="It works: approve" />
        <details><summary>Something should change</summary>
          <Form action={answerChecklist.bind(null, i.id, "IN_PROGRESS")} button="Send" quiet><Field label="What should change?" name="note" max={1000} /></Form></details>
      </>}
      {i.side === "SCHOOL" && (i.status === "NOT_STARTED" || i.status === "IN_PROGRESS") && <details><summary>We have sent this</summary>
        <Form action={answerChecklist.bind(null, i.id, "READY_TO_CHECK")} button="Tell Top Solves" quiet><Field label="Where is it?" name="note" max={1000} optional /></Form></details>}
    </li>
  ));
  return (
    <>
      <h1>Project with Top Solves</h1>
      {items.length === 0 ? <p>There is no list yet. Top Solves adds it when the work starts.</p> : <div className="cols">
        <section className="card"><h2>Top Solves is building</h2><ul className="plain">{list("TOP_SOLVES")}</ul></section>
        <section className="card"><h2>We need from you</h2><ul className="plain">{list("SCHOOL")}</ul></section>
      </div>}
    </>
  );
}
