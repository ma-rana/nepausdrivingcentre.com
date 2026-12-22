// Next.js 16 calls this file proxy.ts (it was middleware.ts). It chooses the portal, renews the login
// and sets the content security policy. The API still checks every login and permission.
import { Tokens } from "@lms/shared";
import { NextResponse, type NextRequest } from "next/server";
import { ACCESS, REFRESH, tokenCookies } from "./lib/cookies";
import { surfaceFor } from "./surface";

const TREES = ["/owner", "/admin", "/account"];

/** New tokens, "ended" when the login is over, or null when the API cannot be reached. */
async function renew(refreshToken: string, ip: string): Promise<Tokens | "ended" | null> {
  try {
    const res = await fetch(`${process.env.API_URL}/auth/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-web-secret": process.env.WEB_TO_API_SECRET ?? "", "x-visitor-ip": ip },
      body: JSON.stringify({ refreshToken }), signal: AbortSignal.timeout(5000), cache: "no-store",
    });
    if (res.ok) return Tokens.parse(await res.json());
    return res.status === 401 ? "ended" : null;
  } catch {
    return null;
  }
}

export async function proxy(req: NextRequest) {
  const surface = surfaceFor(req.headers.get("host"), process.env.PLATFORM_DOMAIN ?? "topsolves.com");
  const path = req.nextUrl.pathname;
  // Internal folder names are never valid public addresses.
  if (!surface || TREES.some((t) => path === t || path.startsWith(`${t}/`))) {
    return new NextResponse("Not found", { status: 404 });
  }

  const refresh = req.cookies.get(REFRESH)?.value;
  const renewed = refresh && !req.cookies.has(ACCESS) ? await renew(refresh, req.headers.get("x-real-ip") ?? "127.0.0.1") : null;
  const newCookies = renewed && renewed !== "ended" ? tokenCookies(renewed) : [];
  for (const c of newCookies) req.cookies.set(c.name, c.value); // so this same page load is logged in

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const policy = [
    "default-src 'self'", `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' ${dev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`, "img-src 'self' data:", "object-src 'none'",
    "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
  ].join("; ");
  const headers = new Headers(req.headers);
  headers.set("content-security-policy", policy); // Next.js reads the nonce from here

  const url = req.nextUrl.clone();
  url.pathname = `${surface.tree}${path === "/" ? "" : path}`;
  const res = NextResponse.rewrite(url, { request: { headers } });
  res.headers.set("content-security-policy", policy);
  for (const c of newCookies) res.cookies.set(c);
  if (renewed === "ended") res.cookies.delete(REFRESH);
  return res;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
