import { login } from "../../../lib/actions";
import { PublicSchool } from "@lms/shared";
import { api, thisSchool } from "../../../lib/api";
import { Form } from "../../../lib/forms";
import { Welcome } from "../../../lib/welcome";

export default async function Page() {
  const school = await api(PublicSchool, `/schools/public?host=${encodeURIComponent((await thisSchool()).host)}`);
  return (
    <Welcome look="school" brand={school.ok ? school.data.name : "Owner portal"} text="Lessons, students, instructors and payments in one place.">
      <h1>Owner portal</h1>
      <Form action={login} button="Log in">
        <label>Email<input name="email" type="email" autoComplete="username" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      </Form>
      <p><a href="/forgot-password">Forgot password?</a></p>
    </Welcome>
  );
}
