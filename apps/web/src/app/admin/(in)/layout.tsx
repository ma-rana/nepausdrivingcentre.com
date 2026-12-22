import { AdminMe } from "@lms/shared";
import type { ReactNode } from "react";
import { adminLogout } from "../../../lib/admin";
import { get } from "../../../lib/api";

export default async function Layout({ children }: { children: ReactNode }) {
  const { email, school } = await get(AdminMe, "/admin/me");
  return (
    <>
      <header><div><strong>Security: {school}</strong><nav><a href="/">Overview</a><a href="/logins">Logins</a><a href="/audit">Audit trail</a></nav><span className="soft">{email}</span><form action={adminLogout}><button className="quiet">Log out</button></form></div></header>
      <main>{children}</main>
    </>
  );
}
