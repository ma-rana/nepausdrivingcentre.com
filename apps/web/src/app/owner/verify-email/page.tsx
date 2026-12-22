import { verifyEmail } from "../../../lib/actions";
import { Form, LinkToken } from "../../../lib/forms";

// A button, because some email programs open links by themselves and would use the link up.
export default function Page() {
  return (
    <main className="narrow"><div className="card">
      <h1>Confirm your email</h1>
      <Form action={verifyEmail} button="Confirm" done="Your email is confirmed. You can now log in to the app."><LinkToken /></Form>
    </div></main>
  );
}
