"use server";
// The Topsolves side of the service portal. Its login has its own cookie and never opens the owner portal.
import { AdminLoginResponse, AdminToken, HelpPerson, Ok, parseAud } from "@lms/shared";
import type { z } from "zod";
import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { FormState } from "./actions";
import { api, thisSchool } from "./api";
import { cookieOptions, gone, TEAM, TEAM_CHALLENGE } from "./cookies";

type F = FormData;
const text = (f: F, name: string) => String(f.get(name) ?? "").trim(), day = (f: F, name: string) => text(f, name) || null;

export async function teamLogin(_: FormState, f: F): Promise<FormState> {
  const result = await api(AdminLoginResponse, "/topsolves/login", { host: (await thisSchool()).host, email: text(f, "email"), password: String(f.get("password") ?? "") });
  if (!result.ok) return { error: result.message };
  (await cookies()).set({ name: TEAM_CHALLENGE, value: result.data.challenge, ...cookieOptions(300) });
  redirect(result.data.next === "TWO_STEP" ? "/topsolves/login/code" : "/topsolves/login/set-up");
}
export async function teamCode(_: FormState, f: F): Promise<FormState> {
  const jar = await cookies(), challenge = jar.get(TEAM_CHALLENGE)?.value;
  if (!challenge) redirect("/topsolves/login");
  const result = await api(AdminToken, "/topsolves/two-step", { challenge, code: text(f, "code").replace(/\s/g, "") });
  if (!result.ok) return { error: result.message };
  jar.set({ name: TEAM, value: result.data.accessToken, ...cookieOptions((Date.parse(result.data.accessExpiresAt) - Date.now()) / 1000) });
  jar.set(gone(TEAM_CHALLENGE));
  redirect("/topsolves");
}
export async function teamLogout() {
  await api(Ok, "/topsolves/logout", {}, "POST", TEAM);
  (await cookies()).set(gone(TEAM));
  redirect("/topsolves/login");
}

async function send(method: "POST" | "PUT", path: string, body: unknown): Promise<FormState> {
  const result = await api(Ok, `/topsolves/${path}`, body, method, TEAM);
  if (!result.ok) return result.status === 401 ? redirect("/topsolves/login") : { error: result.message };
  refresh();
  return { done: true };
}
export const switchFeature = async (name: string, on: boolean, _: FormState, f: F) => send("PUT", "features", { name, on, endsOn: on ? day(f, "endsOn") : null });
export const changePlan = async (_: FormState, f: F) => send("PUT", "plan", { code: text(f, "code"), endsOn: day(f, "endsOn") });
export const changeLimit = async (name: string, _: FormState, f: F) => send("PUT", "limits", { name, value: text(f, "value") ? Number(text(f, "value")) : null, endsOn: text(f, "value") ? day(f, "endsOn") : null });
export const changeStatus = async (_: FormState, f: F) => send("PUT", "status", { status: text(f, "status"), reason: text(f, "reason") });
export const answerRequest = async (id: string, _: FormState, f: F) => send("POST", "requests/answer", { id, state: text(f, "state"), answer: text(f, "answer") });
export async function draftInvoice(_: FormState, f: F): Promise<FormState> {
  let discountCents = 0;
  try {
    if (text(f, "discount")) discountCents = parseAud(text(f, "discount"));
  } catch {
    return { error: "Write the discount like 69 or 69.50" };
  }
  return send("POST", "invoices", { month: text(f, "month"), discountCents, discountReason: text(f, "reason") });
}
export const stepInvoice = async (id: string, step: "SEND" | "PAID") => send("POST", "invoices/step", { id, step });
export const addTask = async (_: FormState, f: F) => send("POST", "checklist", { side: text(f, "side"), title: text(f, "title") });
export const changeTask = async (id: string, _: FormState, f: F) => send("PUT", "checklist", { id, status: day(f, "status"), plannedFor: day(f, "plannedFor") });
export const startHelp = async (_: FormState, f: F) => send("POST", "help", { reason: text(f, "reason") });
export const stopHelp = async () => send("POST", "help/end", {});
export const helpPerson = async (id: string, _: FormState, f: F) => send("POST", "help/act", { id, action: text(f, "action"), reason: text(f, "reason") });
export type Found = FormState & { email?: string; person?: z.output<typeof HelpPerson>["person"] };
/** By POST, so the email address never stands in a web address or a log. */
export async function findPerson(_: Found, f: F): Promise<Found> {
  const email = text(f, "email"), result = await api(HelpPerson, "/topsolves/help/find", { email }, "POST", TEAM);
  return result.ok ? { email, person: result.data.person } : { error: result.message };
}
