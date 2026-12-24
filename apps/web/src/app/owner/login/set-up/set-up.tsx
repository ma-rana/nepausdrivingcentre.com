"use client";
import { useActionState } from "react";
import { confirmSetUp } from "../../../../lib/actions";
import type { Setup } from "../../../../lib/qr";
import { BackupCodes, CodeInput, ScanSteps } from "../../../../lib/two-step";

export function SetUp({ setup }: { setup: Setup | null }) {
  const [state, action, busy] = useActionState(confirmSetUp, {});
  if (state.backupCodes) return <BackupCodes codes={state.backupCodes} button="Go to the portal" />;
  if (!setup) return <p>Two-step login is on. <a href="/">Go to the portal</a></p>;
  return (
    <>
      <p>From now on you log in with your password and a code from your phone. It protects your students&rsquo; details and your school&rsquo;s money, even if somebody learns your password.</p>
      <ScanSteps setup={setup}><form action={action}>
        {state.error && <p className="error" role="alert">{state.error}</p>}
        <CodeInput />
        <button disabled={busy}>{busy ? "Please wait…" : "Turn on"}</button>
      </form></ScanSteps>
    </>
  );
}
