import { login } from "../../../lib/actions";
import { Form } from "../../../lib/forms";

export default function Page() {
  return (
    <main className="narrow"><div className="card">
      <h1>Owner portal</h1>
      <Form action={login} button="Log in">
        <label>Email<input name="email" type="email" autoComplete="username" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      </Form>
      <p><a href="/forgot-password">Forgot password?</a></p>
    </div></main>
  );
}
