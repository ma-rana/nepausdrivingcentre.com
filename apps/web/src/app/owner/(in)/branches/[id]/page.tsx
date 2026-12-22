import { BranchList, LearnerRuleList } from "@lms/shared";
import { notFound } from "next/navigation";
import { get } from "../../../../../lib/api";
import { BranchFields, Field, showDate } from "../../../../../lib/fields";
import { Form } from "../../../../../lib/forms";
import { addLearnerRule, saveBranch, setBranchActive } from "../../../../../lib/office";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = (await get(BranchList, "/branches")).items.find((x) => x.id === id);
  if (!b) notFound();
  const rules = (await get(LearnerRuleList, `/branches/${b.id}/learner-rules`)).items;
  return (
    <>
      <h1>{b.name}</h1><p>{b.status === "ACTIVE" ? "Open" : "Closed"} · {b.state} · {b.timeZone}</p>
      <section className="card"><h2>Details</h2><Form action={saveBranch.bind(null, b.id)} button="Save"><BranchFields b={b} /></Form></section>
      <section className="card"><h2>Learner rules for {b.state}</h2>
        <p className="soft">Check the numbers on the state government&rsquo;s own website. When a rule changes, add the new one with its start date.</p>
        {rules.length === 0 ? <p>None yet.</p> : (
          <ul className="plain">{rules.map((r) => (
            <li key={r.id}><strong>From {showDate(r.effectiveFrom)}</strong>: {r.requiredHours} hours, {r.nightHours} of them at night, for learners under {r.underAge}. {r.logBookWording}</li>
          ))}</ul>
        )}
        <details><summary>Add a rule</summary>
          <Form key={rules.length} action={addLearnerRule.bind(null, b.id)} button="Add rule">
            <div className="grid"><Field label="Starts on" name="effectiveFrom" type="date" /><Field label="Hours needed" name="requiredHours" type="number" />
              <Field label="Night hours" name="nightHours" type="number" /><Field label="For learners under (age)" name="underAge" type="number" /></div>
            <Field label="Text shown to students about their log book" name="logBookWording" max={500} />
          </Form>
        </details>
      </section>
      <section className="card"><h2>{b.status === "ACTIVE" ? "Close this branch" : "Open again"}</h2>
        <p>{b.status === "ACTIVE" ? "Move its students first. Its history stays." : "Students can be added again."}</p>
        <Form action={setBranchActive.bind(null, b.id, b.status !== "ACTIVE")} button={b.status === "ACTIVE" ? "Close branch" : "Open branch"} quiet />
      </section>
    </>
  );
}
