import { TwoStepSetupResponse } from "@lms/shared";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminCode } from "../../../../lib/admin";
import { api } from "../../../../lib/api";
import { CHALLENGE } from "../../../../lib/cookies";
import { Form } from "../../../../lib/forms";
import { withQr } from "../../../../lib/qr";
import { CodeInput, ScanSteps } from "../../../../lib/two-step";

export default async function Page() {
  const challenge = (await cookies()).get(CHALLENGE)?.value, setup = challenge ? await api(TwoStepSetupResponse, "/admin/two-step/setup", { challenge }) : null;
  if (!setup?.ok) redirect("/login");
  return (
    <main className="narrow medium"><div className="card"><h1>Set up two-step login</h1>
      <ScanSteps setup={withQr(setup.data)}><Form action={adminCode} button="Turn on"><CodeInput /></Form></ScanSteps></div></main>
  );
}
