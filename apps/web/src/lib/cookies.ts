import type { Tokens } from "@lms/shared";

// "__Host-" makes the browser refuse the cookie unless it is Secure and belongs to this exact address,
// so one portal's login is never sent to another. Browsers need HTTPS for it, hence the plain name locally.
const production = process.env.NODE_ENV === "production" && process.env.LOCAL_HTTP !== "1";
const name = (n: string) => (production ? `__Host-${n}` : n);
export const ACCESS = name("access");
export const REFRESH = name("refresh");
export const CHALLENGE = name("challenge");
/** Topsolves' own login. It is at the same address as the owner's, so it has its own cookies. */
export const TEAM = name("team");
export const TEAM_CHALLENGE = name("team-challenge");
/** This computer needs no code for 30 days. Kept at log out; the API decides if it still counts. */
export const TRUSTED = name("trusted");

export const cookieOptions = (seconds: number) =>
  ({ httpOnly: true, secure: production, sameSite: "lax", path: "/", maxAge: Math.max(0, Math.floor(seconds)) }) as const;

/** Removes a cookie. `.delete()` leaves out "Secure", and then the browser ignores it for a "__Host-" cookie. */
export const gone = (cookie: string) => ({ name: cookie, value: "", ...cookieOptions(0) });

/** The access cookie disappears a minute early, which tells proxy.ts to renew it. */
export function tokenCookies(t: Tokens) {
  const left = (iso: string) => (Date.parse(iso) - Date.now()) / 1000;
  return [
    { name: ACCESS, value: t.accessToken, ...cookieOptions(left(t.accessExpiresAt) - 60) },
    { name: REFRESH, value: t.refreshToken, ...cookieOptions(left(t.refreshExpiresAt)) },
  ];
}
