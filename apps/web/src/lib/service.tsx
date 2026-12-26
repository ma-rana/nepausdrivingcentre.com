// The parts that both sides of the service portal show.
import { FEATURES, formatAud, type ServiceInvoice, type ServiceRequest, type ServiceView } from "@lms/shared";
import type { ReactNode } from "react";
import { showDate } from "./fields";
import { Badge, Frame, Meter, Tile } from "./frame";
import type { NavGroup } from "./frame-nav";

export const SCHOOL_STATUS = { ACTIVE: ["good", "Active"], PAYMENT_DUE: ["warn", "Payment due"], LIMITED: ["warn", "Limited"], PAUSED: ["bad", "Paused"], CLOSED: ["bad", "Closed"] } as const;
export const LIMIT_NAME = { INSTRUCTORS: "Instructors", ACTIVE_STUDENTS: "Active students", BRANCHES: "Branches" } as const;
export const showDay = (iso: string) => new Date(iso).toLocaleDateString("en-AU", { timeZone: "Australia/Sydney", day: "numeric", month: "short", year: "numeric" });
const showMoment = (iso: string) => new Date(iso).toLocaleString("en-AU", { timeZone: "Australia/Sydney", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
export const showMonth = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-AU", { timeZone: "UTC", month: "long", year: "numeric" });

export function Shell({ side, school, who, links, logout, children }: { side: string; school: string; who: string; links: NavGroup["links"]; logout: () => Promise<void>; children: ReactNode }) {
  return <Frame look="svc" brand="Topsolves" side={side} who={<><strong>{school}</strong><span>{who}</span></>} groups={[{ links }]} foot={<form action={logout}><button className="quiet">Log out</button></form>}>{children}</Frame>;
}

export function Usage({ v }: { v: Pick<ServiceView, "usage" | "lessons30"> }) {
  return (
    <div className="tiles">
      {v.usage.map((u) => (
        <Tile key={u.name} label={LIMIT_NAME[u.name]} value={u.used} of={`of ${u.max}`} note={<>{u.used >= u.max ? "Full: nobody can be added" : u.used >= u.max * 0.8 ? "Almost full" : `${u.max - u.used} free`}{u.endsOn && `, until ${showDate(u.endsOn)}`}</>}><Meter used={u.used} max={u.max} /></Tile>
      ))}
      <Tile label="Lessons done" value={v.lessons30} note="In the last 30 days" />
    </div>
  );
}
export function Health({ h, children }: { h: ServiceView["health"]; children?: ReactNode }) {
  const old = !h.lastBackupAt || Date.now() - Date.parse(h.lastBackupAt) > 26 * 3_600_000;
  return (
    <ul className="plain health">
      <li><span>Emails and reminders</span><Badge tone={h.worker ? "good" : "bad"}>{h.worker ? "Working" : "Not working"}</Badge></li>
      <li><span>Last backup{h.lastBackupAt && <small className="soft"> {showMoment(h.lastBackupAt)}</small>}</span><Badge tone={old ? "warn" : "good"}>{!h.lastBackupAt ? "Not known yet" : old ? "Late" : "Done"}</Badge></li>
      {children}
    </ul>
  );
}

const ANSWER = { OPEN: ["warn", "Waiting for an answer"], DONE: ["good", "Done"], PLANNED: ["plain", "Planned"], DECLINED: ["bad", "Not possible"] } as const;
export function Requests({ items, answer }: { items: ServiceRequest[]; answer?: (id: string) => ReactNode }) {
  if (!items.length) return <p className="soft">No requests yet.</p>;
  return (
    <ul className="plain requests">{items.map((r) => (
      <li key={r.id}>
        <div className="between"><strong>{r.feature ? FEATURES[r.feature].title : "Something else"}</strong><Badge tone={ANSWER[r.state][0]}>{ANSWER[r.state][1]}</Badge></div>
        <p className="pre">{r.message}</p><p className="soft">Asked on {showDay(r.at)}</p>
        {r.answer && <p className="notice pre">{r.answer}<span className="soft"> (Topsolves, {showDay(r.answeredAt!)})</span></p>}
        {r.state === "OPEN" && answer?.(r.id)}
      </li>))}
    </ul>
  );
}

export function Invoices({ items, steps }: { items: ServiceInvoice[]; steps?: (i: ServiceInvoice) => ReactNode }) {
  if (!items.length) return <section className="card"><p className="soft">No invoices yet.</p></section>;
  return items.map((i) => (
    <section className="card" key={i.id}>
      <div className="between"><h2>{showMonth(i.month)}</h2><Badge tone={i.paidAt ? "good" : i.sentAt ? "warn" : "plain"}>{i.paidAt ? (i.amountCents ? "Paid" : "Nothing to pay") : i.sentAt ? "To pay" : "Draft"}</Badge></div>
      <p className="big">{formatAud(i.amountCents)}</p>
      <p className="soft">{i.number}{i.sentAt && `, sent ${showDay(i.sentAt)}`}{i.paidAt && i.amountCents > 0 && `, paid ${showDay(i.paidAt)}`}</p>
      <details><summary>What is included</summary><div className="table"><table><tbody>{i.lines.map((l) => <tr key={l.name}><td>{l.name}</td><td className="num">{l.cents ? formatAud(l.cents) : "Included"}</td></tr>)}</tbody></table></div></details>
      {steps?.(i)}
    </section>
  ));
}

export const HelpRules = () => (
  <section className="card"><h2>What it can do</h2>
    <ul className="plain"><li>Unlock an account</li><li>End somebody’s logins</li><li>Send a link for a new password</li><li>Reset a two-step login, always together with the password</li></ul>
    <h2>What it can never do</h2><p>Open the school portal, or change prices, payments, refunds or lesson credit. Nobody at Topsolves can choose or see a password.</p>
    <p className="soft">Every owner gets a message when it starts and after each step. Everything is listed under Activity in the school portal.</p></section>
);
