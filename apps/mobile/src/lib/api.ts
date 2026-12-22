import { ApiError, Tokens } from "@lms/shared";
import type { z } from "zod";
import { config } from "./config";
import { readLogin, saveLogin } from "./store";

/** Every refusal has a message that is safe to show. */
export class Refused extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: unknown) { super(message); }
}
const offline = () => new Refused(0, "OFFLINE", "No connection. Please check your internet and try again.");

let access: { token: string; until: number } | null = null;
let onEnd: () => void = () => {};
export const whenLoginEnds = (f: () => void) => { onEnd = f; };

async function request(method: string, path: string, body: unknown, token?: string): Promise<{ status: number; json: unknown }> {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15_000);
  try {
    const res = await fetch(config.apiUrl + path, {
      method, signal: stop.signal, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    });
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
  await saveLogin(null);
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
export async function api<S extends z.ZodType>(schema: S, method: string, path: string, body?: unknown): Promise<z.output<S>> {
  const token = access && access.until > Date.now() ? access.token : await renew();
  let res = await request(method, path, body, token);
  if (res.status === 401) res = await request(method, path, body, await renew());
  if (res.status >= 400) throw refusal(res);
  return schema.parse(res.json);
}
export const get = <S extends z.ZodType>(schema: S, path: string) => api(schema, "GET", path);
