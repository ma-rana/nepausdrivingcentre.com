import { forgotPassword } from "../../../lib/actions";
import { Form } from "../../../lib/forms";

export default function Page() {
  return (
    <main className="narrow"><div className="card">
      <h1>Forgot password</h1>
      <Form action={forgotPassword} button="Send me a link"
        done="If this email has an account, a link is on its way. It works for 1 hour.">
        <label>Email<input name="email" type="email" autoComplete="username" required /></label>
      </Form>
      <p><a href="/login">Back to log in</a></p>
    </div></main>
  );
}
