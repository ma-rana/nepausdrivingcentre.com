import { login } from "../../../lib/actions";
import { Form } from "../../../lib/forms";
import { Welcome } from "../../../lib/welcome";

export default function Page() {
  return (
    <Welcome look="svc" brand="Topsolves" text="Your plan, services, invoices and project, always up to date.">
      <h1>Your services</h1><p className="soft">For school owners. Use the same login as in your school portal.</p>
      <Form action={login} button="Log in">
        <label>Email<input name="email" type="email" autoComplete="username" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      </Form>
      <p><a href="/forgot-password">Forgot password?</a></p>
      <p className="soft"><a href="/topsolves/login">Topsolves team</a></p></Welcome>
  );
}
