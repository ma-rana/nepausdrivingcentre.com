import { ApiError, Tokens } from "@lms/shared";
import { useSyncExternalStore } from "react";
import type { z } from "zod";
import { config } from "./config";
import { readCopy, readLogin, removeCopies, saveCopy, saveLogin } from "./store";

/** Every refusal has a message that is safe to show. */
export class Refused extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: unknown) { super(message); }
}
const offline = () => new Refused(0, "OFFLINE", "No connection. Please check your internet and try again.");

let isOffline = false;
const watchers = new Set<() => void>();
function setOffline(now: boolean) {
  if (now === isOffline) return;
  isOffline = now;
  watchers.forEach((f) => f());
}
/** True while the screen shows answers saved on the phone. */
export const useOffline = () => useSyncExternalStore((f) => { watchers.add(f); return () => watchers.delete(f); }, () => isOffline);

let access: { token: string; until: number } | null = null;
let onEnd: () => void = () => {};
export const whenLoginEnds = (f: () => void) => { onEnd = f; };

async function request(method: string, path: string, body: unknown, token?: string, jpeg?: Uint8Array<ArrayBuffer>): Promise<{ status: number; json: unknown }> {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15_000);
  try {
    const res = await fetch(config.apiUrl + path, {
      method, signal: stop.signal, body: jpeg ?? (body === undefined ? undefined : JSON.stringify(body)),
      headers: { "content-type": jpeg ? "image/jpeg" : "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    });
    setOffline(false);
    return { status: res.status, json: await res.json().catch(() => null) };
  } catch {
    throw offline();
  } finally {
    clearTimeout(timer);
  }
}
function refusal({ status, json }: { status: number; json: unknown }): Refused {
  const e = ApiError.safeParse(json);
  return e.success ? new Refused(status, e.data.code, e.data.message, e.data.details) : new Refused(status, "SERVER_ERROR", "Something went wrong. Please try again.");
}

export async function keep(tokens: Tokens) {
  await saveLogin(tokens.refreshToken);
  access = { token: tokens.accessToken, until: Date.parse(tokens.accessExpiresAt) - 60_000 };
}
export async function forget() {
  access = null;
  await Promise.all([saveLogin(null), removeCopies().catch(() => {})]);
}

let renewing: Promise<string> | null = null;
/** One at a time: a refresh token works once, and two uses look like a stolen one. */
function renew(): Promise<string> {
  renewing ??= (async () => {
    const refreshToken = await readLogin();
    const res = refreshToken ? await request("POST", "/auth/refresh", { refreshToken }) : { status: 401, json: null };
    if (res.status === 401) {
      await forget();
      onEnd();
      throw new Refused(401, "NOT_LOGGED_IN", "Please log in again");
    }
    if (res.status >= 400) throw refusal(res); // the server has a problem: the login stays
    await keep(Tokens.parse(res.json));
    return access!.token;
  })().finally(() => { renewing = null; });
  return renewing;
}

/** For login and registration. */
export async function open<S extends z.ZodType>(schema: S, method: string, path: string, body?: unknown): Promise<z.output<S>> {
  const res = await request(method, path, body);
  if (res.status >= 400) throw refusal(res);
  return schema.parse(res.json);
}
export async function api<S extends z.ZodType>(schema: S, method: string, path: string, body?: unknown, jpeg?: Uint8Array<ArrayBuffer>): Promise<z.output<S>> {
  const token = access && access.until > Date.now() ? access.token : await renew();
  let res = await request(method, path, body, token, jpeg);
  if (res.status === 401) res = await request(method, path, body, await renew(), jpeg);
  if (res.status >= 400) throw refusal(res);
  return schema.parse(res.json);
}
export const get = <S extends z.ZodType>(schema: S, path: string) => api(schema, "GET", path);

/** Like `get`, and keeps the answer on the phone. Without a connection it gives the kept one. Never for free times. */
export async function getKept<S extends z.ZodType>(schema: S, path: string): Promise<z.output<S>> {
  try {
    const answer = await get(schema, path);
    await saveCopy(path, answer).catch(() => {}); // a full phone must not stop the screen
    return answer;
  } catch (e) {
    if (!(e instanceof Refused) || e.code !== "OFFLINE") throw e;
    const kept = schema.safeParse(await readCopy(path).catch(() => null));
    if (!kept.success) throw e;
    setOffline(true);
    return kept.data;
  }
}
