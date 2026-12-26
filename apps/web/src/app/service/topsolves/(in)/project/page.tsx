import { ChecklistView, TOP_SOLVES_CHECKLIST } from "@lms/shared";
import { get } from "../../../../../lib/api";
import { Field, Select, showDate } from "../../../../../lib/fields";
import { Form } from "../../../../../lib/forms";
import { Badge, Head, type Tone } from "../../../../../lib/frame";
import { TEAM_LOGIN } from "../../../../../lib/team-view";
import { addTask, changeTask } from "../../../../../lib/team";

const STATUS = { NOT_STARTED: ["plain", "Not started"], IN_PROGRESS: ["warn", "In progress"], READY_TO_CHECK: ["warn", "Ready to check"], DONE: ["good", "Done"] } as const satisfies Record<string, readonly [Tone, string]>;

export default async function Page() {
  const { items } = await get(ChecklistView, "/topsolves/checklist", TEAM_LOGIN);
  const list = (side: "TOP_SOLVES" | "SCHOOL") => <ul className="plain">{items.filter((i) => i.side === side).map((i) => (
    <li key={i.id}><div className="between"><strong>{i.title}</strong><Badge tone={STATUS[i.status][0]}>{STATUS[i.status][1]}</Badge></div>
      {i.schoolNote && <p className="notice pre">{i.schoolNote}</p>}{i.status !== "DONE" && i.plannedFor && <p className="soft">Planned for {showDate(i.plannedFor)}</p>}
      {i.status !== "DONE" && <details><summary>Change</summary><Form key={i.status + i.plannedFor} action={changeTask.bind(null, i.id)} button="Save" quiet><div className="grid">
        <Select label="Status" name="status"><option value="">{STATUS[i.status][1]} (no change)</option>{TOP_SOLVES_CHECKLIST[side][i.status].map((s) => <option key={s} value={s}>{STATUS[s][1]}</option>)}</Select><Field label="Planned for" name="plannedFor" type="date" value={i.plannedFor} optional /></div></Form></details>}
    </li>))}</ul>;
  return (
    <>
      <Head title="Project" /><p>Only the owner can approve what Topsolves built.</p>
      <div className="cols"><section className="card"><h2>Topsolves builds</h2>{list("TOP_SOLVES")}</section><section className="card"><h2>The school sends</h2>{list("SCHOOL")}</section></div>
      <section className="card"><h2>Add an item</h2><Form key={items.length} action={addTask} button="Add"><div className="grid"><Select label="Who does it" name="side"><option value="TOP_SOLVES">Topsolves</option><option value="SCHOOL">The school</option></Select><Field label="What" name="title" max={150} /></div></Form></section>
    </>
  );
}
