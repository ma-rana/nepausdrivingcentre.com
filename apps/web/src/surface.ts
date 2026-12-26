// Which site does this address open? ROUTING ONLY: the API still checks every login and permission.
//
//   portal.<school domain>     -> /owner      run the school
//   admin.<school domain>      -> /admin      security, for that one school
//   admin.topsolves.com        -> /admin      later: every school
//   <school>.topsolves.com     -> /service    plan, switches, invoices, project; /topsolves there is Topsolves' own side
//                              -> /owner      only until the school's own domain works (proxy.ts asks the API)
//
// The public website is a separate static build (docs/WEBSITE.md) and never reaches this app.
import { RESERVED_SUBDOMAINS } from "@lms/shared";

export type Surface =
  | { tree: "/owner" | "/admin"; host: string; school: "own-domain" }
  | { tree: "/service"; host: string; school: "subdomain"; subdomain: string }
  | { tree: "/admin"; host: string; school: "all" };

export function surfaceFor(hostHeader: string | null, platformDomain: string): Surface | null {
  const host = (hostHeader ?? "").toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  const suffix = `.${platformDomain}`;

  if (host.endsWith(suffix)) {
    const name = host.slice(0, -suffix.length);
    if (name === "admin") return { tree: "/admin", host, school: "all" };
    if (!/^[a-z0-9-]+$/.test(name) || RESERVED_SUBDOMAINS.has(name)) return null;
    return { tree: "/service", host, school: "subdomain", subdomain: name };
  }
  // The API then checks that this domain really belongs to a school.
  if (host.startsWith("portal.")) return { tree: "/owner", host, school: "own-domain" };
  if (host.startsWith("admin.")) return { tree: "/admin", host, school: "own-domain" };
  return null;
}
