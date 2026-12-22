import { TwoStepSetupResponse } from "@lms/shared";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminCode } from "../../../../lib/admin";
import { api } from "../../../../lib/api";
import { CHALLENGE } from "../../../../lib/cookies";
import { Form } from "../../../../lib/forms";

export default async function Page() {
  const challenge = (await cookies()).get(CHALLENGE)?.value, setup = challenge ? await api(TwoStepSetupResponse, "/admin/two-step/setup", { challenge }) : null;
  if (!setup?.ok) redirect("/login");
  return (
    <main className="narrow"><div className="card"><h1>Set up two-step login</h1>
      <ol><li>Open an authenticator app on your phone.</li><li>Add an account with this key: <br /><code>{setup.data.secret.match(/.{1,4}/g)?.join(" ")}</code><br /><a href={setup.data.uri}>Or open it on this phone</a></li><li>Enter the 6-digit code it shows.</li></ol>
      <Form action={adminCode} button="Turn on"><label>Code<input name="code" inputMode="numeric" autoComplete="one-time-code" required maxLength={7} /></label></Form></div></main>
  );
}
