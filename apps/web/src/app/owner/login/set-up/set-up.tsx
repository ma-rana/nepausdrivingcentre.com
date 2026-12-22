"use client";
import { useActionState } from "react";
import { confirmSetUp } from "../../../../lib/actions";
import { BackupCodes } from "../../../../lib/forms";

export function SetUp({ setup }: { setup: { secret: string; uri: string } | null }) {
  const [state, action, busy] = useActionState(confirmSetUp, {});
  if (state.backupCodes) return <BackupCodes codes={state.backupCodes} />;
  if (!setup) return <p>Two-step login is on. <a href="/">Go to the portal</a></p>;
  return (
    <>
      <p>This protects your students&rsquo; details and your school&rsquo;s money.</p>
      <ol>
        <li>Install an authenticator app, such as Google Authenticator or Microsoft Authenticator.</li>
        <li>Add an account with this key: <br /><code>{setup.secret.match(/.{1,4}/g)?.join(" ")}</code>
          <br /><a href={setup.uri}>Or open it on this phone</a></li>
        <li>Enter the 6-digit code it shows.</li>
      </ol>
      <form action={action}>
        {state.error && <p className="error" role="alert">{state.error}</p>}
        <label>Code<input name="code" inputMode="numeric" autoComplete="one-time-code" required maxLength={6} /></label>
        <button disabled={busy}>{busy ? "Please wait…" : "Turn on"}</button>
      </form>
    </>
  );
}
