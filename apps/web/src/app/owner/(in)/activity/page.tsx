import { AuditList } from "@lms/shared";
import { get } from "../../../../lib/api";

const WHAT: Record<string, string> = {
  "booking.made": "Booked a lesson", "booking.cancelled": "Cancelled a lesson", "booking.moved": "Moved a lesson", "booking.completed": "Finished a lesson", "booking.no_show": "Student did not come",
  "booking.approved": "Confirmed a lesson", "booking.released": "Lesson not confirmed", "booking.time_retaken": "Another student took a late-cancelled time",
  "payment.recorded": "Recorded a payment", "credit.adjusted": "Corrected credit", "late_fee.paid": "Late fee paid", "late_fee.waived": "Late fee not charged", "product.added": "Added a package or service",
  "product.changed": "Changed a package or service", "settings.changed": "Changed settings", "policy.published": "Published a policy", "order.booked": "Reserved a driving test", "order.status": "Changed an order", "student.registered": "Registered",
  "payment.refunded": "Paid money back", "payment.card": "Card payment", "payment.mismatch": "Card payment does not match", "business.changed": "Changed business details", "cards.connected": "Connected Stripe", "cards.switched": "Switched card payments",
  "data.exported": "Downloaded records", "announcement.sent": "Sent an announcement", "website.changed": "Changed the website", "website.team": "Changed the team on the website", "support.allowed": "Allowed an admin to see names", "support.ended": "Stopped an admin from seeing names", "support.viewed": "An admin looked at a person",
  "feature.switched": "Switched a service", "plan.changed": "Changed the plan", "limit.changed": "Changed a limit", "school.status": "Changed the school’s status", "request.sent": "Asked Topsolves for something", "request.answered": "Answered a request",
  "invoice.drafted": "Prepared a Topsolves invoice", "invoice.sent": "Sent a Topsolves invoice", "invoice.paid": "Topsolves invoice paid", "checklist.added": "Added to the project list", "checklist.changed": "Changed the project list",
  "help.allowed": "Allowed emergency help", "help.started": "Topsolves started emergency help", "help.ended": "Stopped emergency help", "help.looked": "Topsolves looked for an account", "help.unlock": "Topsolves unlocked an account", "help.end_logins": "Topsolves ended a person’s logins", "help.reset_password": "Topsolves asked for a new password", "help.reset_two_step": "Topsolves reset a two-step login",
  "account.lock": "Locked an account", "account.unlock": "Unlocked an account", "account.end_logins": "Ended a person's logins", "account.force_reset": "Asked for a new password",
};
const PAGE: Record<string, string> = { student: "/students/", booking: "/bookings/", instructor: "/instructors/", branch: "/branches/" };
const words = (s: string) => s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[._]/g, " ").toLowerCase();
/** The values that changed. Ids say nothing to a person, so they are left out. */
function show(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  return Object.entries(value).filter(([k, v]) => !/id$/i.test(k) && v !== null && v !== undefined && v !== "")
    .map(([k, v]) => `${words(k.replace(/Cents$/, ""))}: ${/Cents$/.test(k) && typeof v === "number" ? `A$${(v / 100).toFixed(2)}` : Array.isArray(v) ? v.join(", ") : typeof v === "object" ? "changed" : String(v)}`).join("; ");
}

export default async function Page({ searchParams }: { searchParams: Promise<{ before?: string }> }) {
  const { before } = await searchParams;
  const { items, nextCursor } = await get(AuditList, `/audit-log?limit=50${before ? `&cursor=${encodeURIComponent(before)}` : ""}`);
  return (
    <>
      <h1>Activity</h1>
      <p>Every change, by whom. Nothing here can be edited or deleted. <a href="/support">Help from an admin</a></p>
      {items.length === 0 ? <p>Nothing here yet.</p> : (
        <div className="card table"><table>
          <thead><tr><th>When (Perth)</th><th>Who</th><th>What</th><th>Details</th></tr></thead>
          <tbody>{items.map((e) => {
            const page = PAGE[e.recordType], was = show(e.before), now = show(e.after), what = WHAT[e.action] ?? words(e.action);
            return (
              <tr key={e.id}>
                <td>{new Date(e.at).toLocaleString("en-AU", { timeZone: "Australia/Perth", dateStyle: "medium", timeStyle: "short" })}</td>
                <td>{e.actor}</td><td>{page && e.recordId ? <a href={page + e.recordId}>{what}</a> : what}</td>
                <td>{was && <>Before: {was}<br /></>}{now && <>{was && "Now: "}{now}<br /></>}{e.reason && <>Reason: {e.reason}</>}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
      <div className="row">{before && <a href="/activity">Newest</a>}{nextCursor && <a href={`/activity?before=${nextCursor}`}>Older</a>}</div>
    </>
  );
}
