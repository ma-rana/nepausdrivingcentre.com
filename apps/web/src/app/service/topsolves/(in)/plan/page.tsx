import { formatAud, SCHOOL_STATUSES } from "@lms/shared";
import { Field, Select, showDate } from "../../../../../lib/fields";
import { Form } from "../../../../../lib/forms";
import { Badge, Head } from "../../../../../lib/frame";
import { LIMIT_NAME, SCHOOL_STATUS } from "../../../../../lib/service";
import { team } from "../../../../../lib/team-view";
import { changeLimit, changePlan, changeStatus } from "../../../../../lib/team";

const EFFECT = { ACTIVE: "everything works", PAYMENT_DUE: "everything works, owners see a notice", LIMITED: "no new students, bookings or sales", PAUSED: "the school portal is read-only" };

export default async function Page() {
  const v = await team(), [tone, label] = SCHOOL_STATUS[v.school.status];
  return (
    <>
      <Head title="Plan and limits" />
      <div className="cols">
        <section className="card"><h2>Plan</h2><p>Now: <strong>{v.plan.name}</strong>{v.plan.endsOn && ` until ${showDate(v.plan.endsOn)}`}</p>
          <Form key={v.plan.code + v.plan.endsOn} action={changePlan} button="Change plan"><Select label="Plan" name="code" value={v.plan.code}>{v.plans.map((p) => <option key={p.code} value={p.code}>{p.name}, {formatAud(p.monthlyCents)} a month</option>)}</Select><Field label="Last day" name="endsOn" type="date" value={v.plan.endsOn} optional /></Form></section>
        <section className="card"><div className="between"><h2>School</h2><Badge tone={tone}>{label}</Badge></div>
          <Form key={v.school.status} action={changeStatus} button="Change status"><Select label="Status" name="status">{SCHOOL_STATUSES.filter((s) => s !== v.school.status).map((s) => <option key={s} value={s}>{SCHOOL_STATUS[s][1]}: {EFFECT[s]}</option>)}</Select><Field label="Reason (the owner sees it)" name="reason" max={300} /></Form></section>
      </div>
      <h2>Limits</h2><p>Nobody who is already there is removed.</p>
      <div className="cols">{v.usage.map((u) => (
        <section className="card" key={u.name}><h2>{LIMIT_NAME[u.name]}</h2><p><strong>{u.used}</strong> of {u.max} used{u.max !== u.standard && `. The plan has ${u.standard}`}{u.endsOn && `, own limit until ${showDate(u.endsOn)}`}</p>
          <Form key={`${u.max}${u.endsOn}`} action={changeLimit.bind(null, u.name)} button="Save" quiet><div className="grid"><Field label="Limit" name="value" type="number" value={u.max === u.standard ? null : u.max} optional hint={`Empty: the plan's ${u.standard}`} /><Field label="Last day" name="endsOn" type="date" value={u.endsOn} optional /></div></Form></section>))}
      </div>
    </>
  );
}
