"use server";
// The security portal's own login and actions. It lives on another address, so its cookie never meets an owner's.
import { AdminLoginResponse, AdminToken, Ok } from "@lms/shared";
import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { FormState } from "./actions";
import { api, thisSchool } from "./api";
import { ACCESS, CHALLENGE, cookieOptions, gone } from "./cookies";

const text = (f: FormData, name: string) => String(f.get(name) ?? "").trim();
export async function adminLogin(_: FormState, f: FormData): Promise<FormState> {
  const result = await api(AdminLoginResponse, "/admin/login", { host: (await thisSchool()).host, email: text(f, "email"), password: String(f.get("password") ?? "") });
  if (!result.ok) return { error: result.message };
  (await cookies()).set({ name: CHALLENGE, value: result.data.challenge, ...cookieOptions(300) });
  redirect(result.data.next === "TWO_STEP" ? "/login/code" : "/login/set-up");
}
export async function adminCode(_: FormState, f: FormData): Promise<FormState> {
  const jar = await cookies(), challenge = jar.get(CHALLENGE)?.value;
  if (!challenge) redirect("/login");
  const result = await api(AdminToken, "/admin/two-step", { challenge, code: text(f, "code").replace(/\s/g, "") });
  if (!result.ok) return { error: result.message };
  jar.set({ name: ACCESS, value: result.data.accessToken, ...cookieOptions((Date.parse(result.data.accessExpiresAt) - Date.now()) / 1000) });
  jar.set(gone(CHALLENGE));
  redirect("/");
}
export async function adminLogout() {
  await api(Ok, "/admin/logout", {});
  (await cookies()).set(gone(ACCESS));
  redirect("/login");
}
export async function actOnAccount(id: string, _: FormState, f: FormData): Promise<FormState> {
  const result = await api(Ok, "/admin/account", { id, action: text(f, "action"), reason: text(f, "reason") });
  if (!result.ok) return result.status === 401 ? redirect("/login") : { error: result.message };
  refresh();
  return { done: true };
}
