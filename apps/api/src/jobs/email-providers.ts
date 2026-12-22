// The only file that knows the email companies. Resend sends; SMTP2GO, when it has a key, takes over if Resend cannot.
import type { Env } from "../env";

export interface Message { to: string; subject: string; text: string }
export type Keys = Pick<Env, "EMAIL_FROM" | "SMTP2GO_API_KEY" | "RESEND_API_KEY">;

/** Holds only a code. The company's own words can contain the address, and that must not reach a log. */
export class EmailRefused extends Error {}

async function post(name: string, url: string, headers: Record<string, string>, body: object): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "user-agent": "school-mailer/1.0", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  } catch (e) {
    throw new EmailRefused(`${name} did not answer (${e instanceof Error ? e.name : "error"})`);
  }
  const answer = await res.json().catch(() => null);
  if (!res.ok) throw new EmailRefused(`${name} refused (${res.status})`);
  return answer;
}

export async function viaSmtp2go(k: Keys, m: Message): Promise<void> {
  // The Australian address. The general one picks a country by itself.
  const answer = await post("SMTP2GO", "https://au-api.smtp2go.com/v3/email/send", { "x-smtp2go-api-key": k.SMTP2GO_API_KEY! }, { sender: k.EMAIL_FROM, to: [m.to], subject: m.subject, text_body: m.text });
  // It answers 200 even when the email was not accepted.
  if (answer?.data?.succeeded !== 1) throw new EmailRefused("SMTP2GO did not accept the email");
}

/** `onceKey`: Resend ignores a second email with the same key for 24 hours. */
export async function viaResend(k: Keys, m: Message, onceKey?: string): Promise<void> {
  await post("Resend", "https://api.resend.com/emails", { authorization: `Bearer ${k.RESEND_API_KEY}`, ...(onceKey ? { "idempotency-key": onceKey } : {}) }, { from: k.EMAIL_FROM, to: [m.to], subject: m.subject, text: m.text });
}
