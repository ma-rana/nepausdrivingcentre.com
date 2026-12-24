"use server";
import { BackupCodesResponse, LoginResponse, NewPhoneResponse, Ok, TwoStepConfirmResponse, TwoStepLoginResponse, type Tokens } from "@lms/shared";
import { refresh } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { api, thisSchool } from "./api";
import { ACCESS, CHALLENGE, cookieOptions, gone, REFRESH, tokenCookies, TRUSTED } from "./cookies";
import { withQr, type Setup } from "./qr";

export interface FormState { error?: string; done?: boolean; backupCodes?: string[]; setup?: Setup; change?: string }

const text = (form: FormData, name: string) => String(form.get(name) ?? "");

const code = (form: FormData) => text(form, "code").replace(/\s/g, "");
/** "Chrome on Windows": enough to recognise a computer in a list. */
async function device() {
  const ua = (await headers()).get("user-agent") ?? "", find = (l: [RegExp, string][]) => l.find(([r]) => r.test(ua))?.[1];
  return [find([[/Edg/, "Edge"], [/OPR/, "Opera"], [/Firefox|FxiOS/, "Firefox"], [/Chrome|CriOS/, "Chrome"], [/Safari/, "Safari"]]) ?? "Browser", find([[/iPhone/, "iPhone"], [/iPad/, "iPad"], [/Android/, "Android"], [/Windows/, "Windows"], [/Mac OS/, "Mac"], [/Linux/, "Linux"]])].filter(Boolean).join(" on ");
}

async function save(tokens: Tokens) {
  const jar = await cookies();
  for (const c of tokenCookies(tokens)) jar.set(c);
  jar.set(gone(CHALLENGE));
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const result = await api(LoginResponse, "/auth/login", {
    school: await thisSchool(), audience: "OWNER_PORTAL", device: await device(),
    email: text(form, "email"), password: text(form, "password"), trustedDevice: (await cookies()).get(TRUSTED)?.value,
  });
  if (!result.ok) return { error: result.message };
  if (result.data.next === "DONE") {
    await save(result.data.tokens);
    redirect("/");
  }
  (await cookies()).set({ name: CHALLENGE, value: result.data.challenge, ...cookieOptions(300) });
  redirect(result.data.next === "TWO_STEP" ? "/login/code" : "/login/set-up");
}

export async function enterCode(_: FormState, form: FormData): Promise<FormState> {
  const challenge = (await cookies()).get(CHALLENGE)?.value;
  if (!challenge) redirect("/login");
  const result = await api(TwoStepLoginResponse, "/auth/two-step", { challenge, code: code(form), trust: form.has("trust"), device: await device() });
  if (!result.ok) return { error: result.message };
  const { trustedDevice: trusted } = result.data;
  if (trusted) (await cookies()).set({ name: TRUSTED, value: trusted.token, ...cookieOptions((Date.parse(trusted.expiresAt) - Date.now()) / 1000) });
  await save(result.data);
  redirect("/");
}

export async function confirmSetUp(_: FormState, form: FormData): Promise<FormState> {
  const challenge = (await cookies()).get(CHALLENGE)?.value;
  if (!challenge) redirect("/login");
  const result = await api(TwoStepConfirmResponse, "/auth/two-step/confirm", { challenge, code: code(form) });
  if (!result.ok) return { error: result.message };
  await save(result.data.tokens);
  return { backupCodes: result.data.backupCodes };
}

const proof = (form: FormData) => ({ password: text(form, "password"), code: code(form) });
export async function renewBackupCodes(_: FormState, form: FormData): Promise<FormState> {
  const result = await api(BackupCodesResponse, "/auth/my-two-step/backup-codes", proof(form));
  return result.ok ? { backupCodes: result.data.backupCodes } : { error: result.message };
}
export async function startNewPhone(_: FormState, form: FormData): Promise<FormState> {
  const result = await api(NewPhoneResponse, "/auth/my-two-step/new-phone", proof(form));
  return result.ok ? { setup: withQr(result.data), change: result.data.change } : { error: result.message };
}
export async function confirmNewPhone(_: FormState, form: FormData): Promise<FormState> {
  const result = await api(BackupCodesResponse, "/auth/my-two-step/new-phone/confirm", { change: text(form, "change"), code: code(form) });
  return result.ok ? { backupCodes: result.data.backupCodes } : { error: result.message };
}
export async function forgetDevices(): Promise<FormState> {
  const result = await api(Ok, "/auth/my-two-step/forget-devices", {});
  if (!result.ok) return { error: result.message };
  (await cookies()).set(gone(TRUSTED));
  refresh();
  return { done: true };
}

async function leave(path: string) {
  await api(Ok, path, {});
  const jar = await cookies();
  jar.set(gone(ACCESS));
  jar.set(gone(REFRESH));
  redirect("/login");
}
export const logout = async () => leave("/auth/logout");
export const logoutAll = async () => leave("/auth/logout-all");

export async function forgotPassword(_: FormState, form: FormData): Promise<FormState> {
  const result = await api(Ok, "/auth/forgot-password", { school: await thisSchool(), email: text(form, "email") });
  return result.ok ? { done: true } : { error: result.message };
}

export async function resetPassword(_: FormState, form: FormData): Promise<FormState> {
  if (text(form, "password") !== text(form, "again")) return { error: "The two passwords are not the same" };
  const result = await api(Ok, "/auth/reset-password", { token: text(form, "token"), password: text(form, "password") });
  return result.ok ? { done: true } : { error: result.message };
}

export async function verifyEmail(_: FormState, form: FormData): Promise<FormState> {
  const result = await api(Ok, "/auth/verify-email", { token: text(form, "token") });
  return result.ok ? { done: true } : { error: result.message };
}
