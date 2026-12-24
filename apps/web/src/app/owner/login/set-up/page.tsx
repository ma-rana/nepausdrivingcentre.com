import { TwoStepSetupResponse } from "@lms/shared";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { api } from "../../../../lib/api";
import { ACCESS, CHALLENGE } from "../../../../lib/cookies";
import { withQr } from "../../../../lib/qr";
import { SetUp } from "./set-up";

export default async function Page() {
  const jar = await cookies();
  // Next.js renders this page again right after the code is accepted. By then the person is logged in,
  // and <SetUp> must stay on the screen: it is showing the backup codes for the only time.
  const loggedIn = jar.has(ACCESS);
  const challenge = jar.get(CHALLENGE)?.value;
  const setup = challenge && !loggedIn ? await api(TwoStepSetupResponse, "/auth/two-step/setup", { challenge }) : null;
  if (!setup?.ok && !loggedIn) redirect("/login");
  return (
    <main className="narrow medium"><div className="card">
      <h1>Set up two-step login</h1>
      <SetUp setup={setup?.ok ? withQr(setup.data) : null} />
    </div></main>
  );
}
