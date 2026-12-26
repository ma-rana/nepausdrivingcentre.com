import "server-only";
import { ApiError, Me } from "@lms/shared";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { z } from "zod";
import { ACCESS } from "./cookies";

export type Result<T> = { ok: true; data: T } | { ok: false; status: number; code: string; message: string };

const down = { ok: false, status: 503, code: "API_DOWN", message: "The service is not available. Please try again soon." } as const;

/** Calls the API from the server. The browser never sees a token. */
export async function api<S extends z.ZodType>(schema: S, path: string, body?: unknown, method = body === undefined ? "GET" : "POST", login = ACCESS): Promise<Result<z.output<S>>> {
  const [jar, head] = await Promise.all([cookies(), headers()]);
  const token = jar.get(login)?.value;
  let res: Response;
  try {
    res = await fetch(`${process.env.API_URL}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        "x-web-secret": process.env.WEB_TO_API_SECRET ?? "",
        "x-visitor-ip": head.get("x-real-ip") ?? "127.0.0.1",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return down;
  }
  const json: unknown = await res.json().catch(() => null);
  if (res.ok) return { ok: true, data: schema.parse(json) };
  const error = ApiError.safeParse(json);
  return error.success ? { ok: false, status: res.status, ...error.data } : down;
}

/** For pages behind the login. */
export async function get<S extends z.ZodType>(schema: S, path: string, from: { login: string; page: string } = { login: ACCESS, page: "/login" }): Promise<z.output<S>> {
  const result = await api(schema, path, undefined, "GET", from.login);
  if (result.ok) return result.data;
  if (result.status === 401) redirect(from.page);
  if (result.status === 404) notFound();
  throw new Error(result.code); // shown by error.tsx
}
export const me = () => get(Me, "/me");

/** Tells the API which school to look in. It proves nothing by itself. */
export async function thisSchool() {
  return { host: ((await headers()).get("host") ?? "").replace(/:\d+$/, "") };
}
