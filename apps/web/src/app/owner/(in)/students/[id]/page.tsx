import { Account, BookingList, BranchList, InstructorList, PaymentList, ProductList, Progress, STUDENT_TRANSITIONS, StudentDetail, type StudentStatus } from "@lms/shared";
import { get } from "../../../../../lib/api";
import { AccountCards, Lessons } from "../../../../../lib/lessons";
import { Field, Select, showDate, StudentBadge, StudentFields } from "../../../../../lib/fields";
import { Head } from "../../../../../lib/frame";
import { ProgressCard } from "../../../../../lib/progress";
import { PaymentsCard } from "../../../../../lib/payments";
import { Form } from "../../../../../lib/forms";
import { addAddress, checkLicence, placeStudent, removeAddress, saveStudent, setStudentStatus } from "../../../../../lib/office";

const BUTTON: Record<StudentStatus, string> = { PENDING: "", ACTIVE: "Make active", ON_HOLD: "Put on hold", PASSED: "Passed the test", LEFT: "Has left" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [s, branches, instructors, account, lessons, products, progress, payments] = await Promise.all([
    get(StudentDetail, `/students/${encodeURIComponent(id)}`), get(BranchList, "/branches"), get(InstructorList, "/instructors"),
    get(Account, `/students/${encodeURIComponent(id)}/account`), get(BookingList, `/students/${encodeURIComponent(id)}/bookings`), get(ProductList, "/products"),
    get(Progress, `/students/${encodeURIComponent(id)}/progress`), get(PaymentList, `/students/${encodeURIComponent(id)}/payments`),
  ]);
  return (
    <>
      <Head title={s.name} about={<>{s.branch.name} · <a href={`mailto:${s.email}`}>{s.email}</a></>}><StudentBadge status={s.status} /><a className="button" href={`/students/${s.id}/book`}>Book a lesson</a></Head>
      <section className="card"><h2>Lessons</h2>
        <Lessons items={lessons.items} />
      </section>
      <ProgressCard progress={progress} />
      <AccountCards studentId={s.id} account={account} products={products.items.filter((p) => p.branchId === s.branch.id && p.visible)} />
      <PaymentsCard studentId={s.id} items={payments.items} />
      <div className="cols">
        <section className="card"><h2>Status</h2>
          {s.status === "PENDING" && !s.licenceCheckedAt && <p>Check the learner licence, then approve.</p>}
          <div className="row">{STUDENT_TRANSITIONS[s.status].map((to) => (
            <Form key={to} action={setStudentStatus.bind(null, s.id, to)} button={s.status === "PENDING" && to === "ACTIVE" ? "Approve" : BUTTON[to]} quiet={to !== "ACTIVE"} />
          ))}</div>
        </section>
        <section className="card"><h2>Learner licence</h2>
          <p>{s.licenceCheckedAt && s.licenceExpiresOn ? <>Checked. It ends on {showDate(s.licenceExpiresOn)}.</> : "Not checked yet."}</p>
          <Form action={checkLicence.bind(null, s.id)} button="I have seen the licence">
            <Field label="Licence ends" name="expiresOn" type="date" hint="Do not write down the licence number or take a photo." />
          </Form>
        </section>
        <section className="card"><h2>Instructor</h2>
          <Form action={placeStudent.bind(null, s.id)} button="Save">
            <Select label="Branch and instructor" name="place" value={`${s.branch.id}${s.instructor ? `:${s.instructor.id}` : ""}`}>
              {branches.items.filter((b) => b.status === "ACTIVE" || b.id === s.branch.id).map((b) => (
                <optgroup key={b.id} label={b.name}>
                  <option value={b.id}>{b.name}: no instructor yet</option>
                  {instructors.items.filter((i) => i.branchId === b.id && (i.active || i.id === s.instructor?.id)).map((i) => (
                    <option key={i.id} value={`${b.id}:${i.id}`}>{i.name} ({i.students} of {i.maxStudents} students)</option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </Form>
        </section>
        <section className="card"><h2>Pick-up addresses</h2>
          {s.addresses.length === 0 ? <p>None yet.</p> : (
            <ul className="plain">{s.addresses.map((a) => (
              <li key={a.id} className="row"><span><strong>{a.label}</strong>: {a.street}, {a.suburb} {a.postcode}</span>
                <Form action={removeAddress.bind(null, s.id, a.id)} button="Remove" quiet /></li>
            ))}</ul>
          )}
          <details><summary>Add an address</summary>
            <Form key={s.addresses.length} action={addAddress.bind(null, s.id)} button="Add">
              <div className="grid"><Field label="Name" name="label" hint="Such as Home or School" /><Field label="Street" name="street" />
                <Field label="Suburb" name="suburb" /><Field label="Postcode" name="postcode" max={4} /></div>
            </Form>
          </details>
        </section>
      </div>
      <section className="card"><h2>Details</h2>
        <Form action={saveStudent.bind(null, s.id)} button="Save"><StudentFields s={s} /></Form>
      </section>
    </>
  );
}
