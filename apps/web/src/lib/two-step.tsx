"use client";
import { useActionState, useState, type ReactNode } from "react";
import { confirmNewPhone, enterCode, startNewPhone, type FormState } from "./actions";
import { Form } from "./forms";
import type { Setup } from "./qr";

export function CodeInput({ label = "6-digit code", focus = false }: { label?: string; focus?: boolean }) {
  return <label>{label}<input className="code-input" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" title="The 6 digits from your app" placeholder="000000" required maxLength={7} autoFocus={focus} /></label>;
}

function Copy({ text, label }: { text: string; label: string }) {
  const [said, say] = useState("");
  return <button type="button" className="quiet" onClick={async () => { try { await navigator.clipboard.writeText(text); say("Copied"); } catch { say("Please copy it by hand"); } setTimeout(() => say(""), 2500); }}><span aria-live="polite">{said || label}</span></button>;
}

/** Steps 1 and 2 of setting up a phone. Step 3 is the form in `children`. */
export function ScanSteps({ setup, children }: { setup: Setup; children: ReactNode }) {
  const { qr, secret, account, uri } = setup;
  return (
    <ol className="steps">
      <li><h2>Get an authenticator app</h2><p className="soft">Google Authenticator and Microsoft Authenticator are free. Any other one works too.</p></li>
      <li><h2>Scan this code with the app</h2><p className="soft">In the app, choose “Add” or “+”, then “Scan a QR code”.</p>
        <svg className="qr" viewBox={`-4 -4 ${qr.size + 8} ${qr.size + 8}`} role="img" aria-label="QR code for your authenticator app" shapeRendering="crispEdges"><path fill="#fff" d={`M-4-4h${qr.size + 8}v${qr.size + 8}h-${qr.size + 8}z`} /><path fill="#000" d={qr.path} /></svg>
        <p><a href={uri}>On your phone now? Open it in the app</a></p>
        <details><summary>Can’t scan it?</summary>
          <p>Choose “Enter a setup key” in the app and type:</p>
          <dl><dt>Account</dt><dd>{account}</dd><dt>Key</dt><dd><code>{secret.match(/.{1,4}/g)?.join(" ")}</code></dd><dt>Type</dt><dd>Time based</dd></dl>
          <Copy text={secret} label="Copy the key" />
        </details></li>
      <li><h2>Enter the code it shows</h2>{children}</li>
    </ol>
  );
}

export function BackupCodes({ codes, next = "/", button = "Continue" }: { codes: string[]; next?: string; button?: string }) {
  const [saved, setSaved] = useState(false), text = codes.join("\n");
  const download = () => {
    const url = URL.createObjectURL(new Blob([`Backup codes for ${location.host}\r\nMade on ${new Date().toLocaleDateString("en-AU")}. Each code works once.\r\n\r\n${codes.join("\r\n")}\r\n`], { type: "text/plain" })), a = document.createElement("a");
    a.href = url; a.download = "backup-codes.txt"; a.click(); URL.revokeObjectURL(url);
  };
  return (
    <div>
      <p className="good" role="status">Two-step login is on.</p>
      <h2>Save your backup codes</h2>
      <p>If you lose your phone, each code lets you in once. Keep them in a password manager or on paper, not only on that phone. <strong>They are not shown again.</strong></p>
      <ul className="codes print">{codes.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
      <div className="row"><Copy text={text} label="Copy" /><button type="button" className="quiet" onClick={download}>Download</button><button type="button" className="quiet" onClick={() => print()}>Print</button></div>
      <label className="tick"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />I have saved my backup codes</label>
      <button type="button" disabled={!saved} onClick={() => location.assign(next)}>{button}</button>
    </div>
  );
}

export function EnterCode() {
  const [backup, setBackup] = useState(false);
  return (
    <>
      <p className="soft">{backup ? "Enter one of the codes you saved. Each one works once." : "Open your authenticator app and enter the code it shows."}</p>
      <Form key={String(backup)} action={enterCode} button="Log in">
        {backup ? <label>Backup code<input name="code" autoComplete="off" autoCapitalize="none" placeholder="xxxxx-xxxxx" required maxLength={11} autoFocus /></label> : <>
          <CodeInput focus />
          <label className="tick"><input type="checkbox" name="trust" />Don’t ask for a code on this computer for 30 days<span className="soft">Only on your own computer, never on a shared one.</span></label></>}
      </Form>
      <p><button type="button" className="link" onClick={() => setBackup(!backup)}>{backup ? "Use the authenticator app" : "Lost your phone? Use a backup code"}</button></p>
    </>
  );
}

const Proof = () => <><label>Your password<input name="password" type="password" autoComplete="current-password" required /></label><label>Code from your app, or a backup code<input name="code" autoComplete="one-time-code" autoCapitalize="none" required maxLength={11} /></label></>;

export function RenewBackupCodes({ action }: { action: (s: FormState, f: FormData) => Promise<FormState> }) {
  const [state, run, busy] = useActionState(action, {});
  if (state.backupCodes) return <BackupCodes codes={state.backupCodes} next="/security" button="Done" />;
  return <form action={run}>{state.error && <p className="error" role="alert">{state.error}</p>}<p>Your old backup codes stop working.</p><Proof /><button disabled={busy}>{busy ? "Please wait…" : "Make new codes"}</button></form>;
}

export function NewPhone() {
  const [start, begin, starting] = useActionState(startNewPhone, {}), [done, finish, busy] = useActionState(confirmNewPhone, {});
  if (done.backupCodes) return <BackupCodes codes={done.backupCodes} next="/security" button="Done" />;
  if (!start.setup) return <form action={begin}>{start.error && <p className="error" role="alert">{start.error}</p>}<p>Your old phone keeps working until the new one is ready.</p><Proof /><button disabled={starting}>{starting ? "Please wait…" : "Set up a new phone"}</button></form>;
  return (
    <ScanSteps setup={start.setup}><form action={finish}>
      {done.error && <p className="error" role="alert">{done.error}</p>}
      <input type="hidden" name="change" value={start.change} /><CodeInput label="Code from the new phone" />
      <p className="soft">You get new backup codes, and every other login ends.</p><button disabled={busy}>{busy ? "Please wait…" : "Move to this phone"}</button>
    </form></ScanSteps>
  );
}
