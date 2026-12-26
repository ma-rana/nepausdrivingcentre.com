import { Field, Select } from "../../../../../lib/fields";
import { Form } from "../../../../../lib/forms";
import { Head } from "../../../../../lib/frame";
import { Requests } from "../../../../../lib/service";
import { team } from "../../../../../lib/team-view";
import { answerRequest } from "../../../../../lib/team";

export default async function Page() {
  return (
    <>
      <Head title="Requests" /><p>An answer cannot be changed later. Switching a service on is a separate step, under Services.</p>
      <section className="card"><Requests items={(await team()).requests} answer={(id) => (
        <Form action={answerRequest.bind(null, id)} button="Send answer"><Select label="Answer" name="state"><option value="DONE">Done</option><option value="PLANNED">Planned</option><option value="DECLINED">Not possible</option></Select><Field label="Message to the school" name="answer" max={300} /></Form>)} /></section>
    </>
  );
}
