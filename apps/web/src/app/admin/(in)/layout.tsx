import { AdminMe } from "@lms/shared";
import type { ReactNode } from "react";
import { adminLogout } from "../../../lib/admin";
import { get } from "../../../lib/api";
import { Frame } from "../../../lib/frame";

export default async function Layout({ children }: { children: ReactNode }) {
  const { email, school } = await get(AdminMe, "/admin/me");
  return <Frame look="guard" brand={school} side="Security portal" who={<span>{email}</span>} groups={[{ links: [{ href: "/", label: "Overview", icon: "home" }, { href: "/logins", label: "Logins", icon: "key" }, { href: "/audit", label: "Audit trail", icon: "clock" }] }]} foot={<form action={adminLogout}><button className="quiet">Log out</button></form>}>{children}</Frame>;
}
