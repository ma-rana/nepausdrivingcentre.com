import type { Tokens } from "@lms/shared";

// "__Host-" makes the browser refuse the cookie unless it is Secure and belongs to this exact address,
// so one portal's login is never sent to another. Browsers need HTTPS for it, hence the plain name locally.
const production = process.env.NODE_ENV === "production" && process.env.LOCAL_HTTP !== "1";
const name = (n: string) => (production ? `__Host-${n}` : n);
export const ACCESS = name("access");
export const REFRESH = name("refresh");
export const CHALLENGE = name("challenge");

export const cookieOptions = (seconds: number) =>
  ({ httpOnly: true, secure: production, sameSite: "lax", path: "/", maxAge: Math.max(0, Math.floor(seconds)) }) as const;

/** The access cookie disappears a minute early, which tells proxy.ts to renew it. */
export function tokenCookies(t: Tokens) {
  const left = (iso: string) => (Date.parse(iso) - Date.now()) / 1000;
  return [
    { name: ACCESS, value: t.accessToken, ...cookieOptions(left(t.accessExpiresAt) - 60) },
    { name: REFRESH, value: t.refreshToken, ...cookieOptions(left(t.refreshExpiresAt)) },
  ];
}
