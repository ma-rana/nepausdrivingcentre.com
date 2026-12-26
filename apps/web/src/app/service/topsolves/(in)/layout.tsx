import type { ReactNode } from "react";
import { Shell } from "../../../../lib/service";
import { team } from "../../../../lib/team-view";
import { teamLogout } from "../../../../lib/team";

export default async function Layout({ children }: { children: ReactNode }) {
  const { email, school } = await team();
  return <Shell side="Team" school={school.name} who={email} logout={teamLogout} links={[{ href: "/topsolves", label: "Overview", icon: "home" }, { href: "/topsolves/services", label: "Services", icon: "switches" }, { href: "/topsolves/plan", label: "Plan and limits", icon: "sliders" }, { href: "/topsolves/requests", label: "Requests", icon: "message" }, { href: "/topsolves/invoices", label: "Invoices", icon: "file" }, { href: "/topsolves/project", label: "Project", icon: "list" }, { href: "/topsolves/help", label: "Emergency help", icon: "lifebuoy" }]}>{children}</Shell>;
}
