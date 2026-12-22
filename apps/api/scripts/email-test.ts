// Sends one test email through each company, so the backup is known to work before it is needed:
//   npm run email-test -w @lms/api -- --to you@example.com
import { parseArgs } from "node:util";
import { loadEnv } from "../src/env";
import { viaResend, viaSmtp2go } from "../src/jobs/email-providers";

const { to } = parseArgs({ options: { to: { type: "string" } } }).values;
if (!to?.includes("@")) throw new Error("Use: --to you@example.com");
const env = loadEnv();
for (const [name, key, send] of [["Resend", env.RESEND_API_KEY, viaResend], ["SMTP2GO", env.SMTP2GO_API_KEY, viaSmtp2go]] as const) {
  if (!key) { console.log(`${name}: no key in .env${name === "SMTP2GO" ? " (optional backup)" : ""}`); continue; }
  try {
    await send(env, { to, subject: `Test through ${name}`, text: `This email came through ${name}.` });
    console.log(`${name}: accepted. Check the inbox and the spam folder.`);
  } catch (e) {
    process.exitCode = 1;
    console.log(`${name}: NOT sent. ${e instanceof Error ? e.message : ""}`);
  }
}
