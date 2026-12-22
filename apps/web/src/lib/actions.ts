"use server";
import { LoginResponse, Ok, Tokens, TwoStepConfirmResponse } from "@lms/shared";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { api, thisSchool } from "./api";
import { ACCESS, CHALLENGE, cookieOptions, REFRESH, tokenCookies } from "./cookies";

export interface FormState { error?: string; done?: boolean; backupCodes?: string[] }

const text = (form: FormData, name: string) => String(form.get(name) ?? "");

async function save(tokens: Tokens) {
  const jar = await cookies();
  for (const c of tokenCookies(tokens)) jar.set(c);
  jar.delete(CHALLENGE);
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const result = await api(LoginResponse, "/auth/login", {
    school: await thisSchool(), audience: "OWNER_PORTAL", device: "Browser",
    email: text(form, "email"), password: text(form, "password"),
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
  const result = await api(Tokens, "/auth/two-step", { challenge, code: text(form, "code") });
  if (!result.ok) return { error: result.message };
  await save(result.data);
  redirect("/");
}

export async function confirmSetUp(_: FormState, form: FormData): Promise<FormState> {
  const challenge = (await cookies()).get(CHALLENGE)?.value;
  if (!challenge) redirect("/login");
  const result = await api(TwoStepConfirmResponse, "/auth/two-step/confirm", { challenge, code: text(form, "code") });
  if (!result.ok) return { error: result.message };
  await save(result.data.tokens);
  return { backupCodes: result.data.backupCodes };
}

async function leave(path: string) {
  await api(Ok, path, {});
  const jar = await cookies();
  jar.delete(ACCESS);
  jar.delete(REFRESH);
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
