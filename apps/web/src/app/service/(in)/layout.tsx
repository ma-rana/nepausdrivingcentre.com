import type { ReactNode } from "react";
import { logout } from "../../../lib/actions";
import { me } from "../../../lib/api";
import { Shell } from "../../../lib/service";

export default async function Layout({ children }: { children: ReactNode }) {
  const { name, school } = await me();
  return <Shell side="Service portal" school={school.name} who={name} logout={logout} links={[{ href: "/", label: "Overview", icon: "home" }, { href: "/services", label: "Services", icon: "switches" }, { href: "/invoices", label: "Invoices", icon: "file" }, { href: "/project", label: "Project", icon: "list" }, { href: "/help", label: "Emergency help", icon: "lifebuoy" }]}>{children}</Shell>;
}
