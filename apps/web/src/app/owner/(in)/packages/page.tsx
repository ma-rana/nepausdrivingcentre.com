import { BranchList, formatAud, ProductList, type Product } from "@lms/shared";
import type { z } from "zod";
import { get } from "../../../../lib/api";
import { Field, Select } from "../../../../lib/fields";
import { Form } from "../../../../lib/forms";
import { hours } from "../../../../lib/lessons";
import { addProduct, saveProduct } from "../../../../lib/office";

const Fields = ({ p }: { p?: z.output<typeof Product> }) => (
  <>
    <div className="grid">
      <Field label="Name" name="name" value={p?.name} max={80} /><Field label="Price (A$)" name="price" value={p && (p.priceCents / 100).toFixed(2)} />
      {(!p || p.type === "PACKAGE") && <Field label="Lesson time in minutes" name="minutes" type="number" value={p?.minutes} optional={!p} hint="Packages only: 10 lessons of 60 minutes is 600" />}
      <Field label="Ends after (days)" name="expiryDays" type="number" value={p?.expiryDays} optional hint="Empty: never" />
    </div>
    <label>Description<textarea name="description" rows={2} maxLength={1000} defaultValue={p?.description} /></label>
    <p className="soft">For a driving test, say whether the government test fee is included.</p>
    <label><input type="checkbox" name="needsInstructor" defaultChecked={p?.needsInstructor} />Reserves the instructor and car, such as a driving test</label>
    <label><input type="checkbox" name="visible" defaultChecked={p?.visible ?? true} />For sale</label>
  </>
);

export default async function Page() {
  const [{ items }, branches] = await Promise.all([get(ProductList, "/products"), get(BranchList, "/branches")]);
  return (
    <>
      <h1>Packages and services</h1>
      <p>A new price applies to new sales only.</p>
      {branches.items.filter((b) => b.status === "ACTIVE").map((b) => (
        <section className="card" key={b.id}><h2>{b.name}</h2>
          {items.every((p) => p.branchId !== b.id) && <p>Nothing for sale yet.</p>}
          {items.filter((p) => p.branchId === b.id).map((p) => (
            <details key={p.id}><summary>{p.name}, {formatAud(p.priceCents)}{p.minutes && ` (${hours(p.minutes)}, ${formatAud(Math.round((p.priceCents * 60) / p.minutes))} an hour)`}{!p.visible && ", not for sale"}</summary>
              <Form action={saveProduct.bind(null, p.id, p.type === "PACKAGE")} button="Save"><Fields p={p} /></Form></details>
          ))}
        </section>
      ))}
      <section className="card"><h2>Add an item</h2>
        <Form key={items.length} action={addProduct} button="Add">
          <div className="grid">
            <Select label="Branch" name="branchId">{branches.items.filter((b) => b.status === "ACTIVE").map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
            <Select label="Kind" name="type"><option value="PACKAGE">Package of lessons</option><option value="SERVICE">Service, such as a driving test</option><option value="ADD_ON">Extra, such as car use</option></Select>
          </div>
          <Fields />
        </Form>
      </section>
    </>
  );
}
