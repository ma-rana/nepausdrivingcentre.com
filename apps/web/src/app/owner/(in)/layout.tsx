import type { ReactNode } from "react";
import { logout, logoutAll } from "../../../lib/actions";
import { me } from "../../../lib/api";
import { Frame, Person } from "../../../lib/frame";

export default async function Layout({ children }: { children: ReactNode }) {
  const { name, school, off } = await me(), noContent = off.includes("LESSON_CARDS") && off.includes("SESSION_QUIZ");
  return (
    <Frame look="school" brand={school.name} side="Owner portal" who={<Person name={name} />} groups={[
      { links: [{ href: "/", label: "Home", icon: "home" }, { href: "/calendar", label: "Calendar", icon: "calendar" }, { href: "/students", label: "Students", icon: "people" }, { href: "/instructors", label: "Instructors", icon: "car" }] },
      { title: "Business", links: [{ href: "/packages", label: "Packages", icon: "package" }, { href: "/payments", label: "Payments", icon: "card" }, { href: "/reports", label: "Reports", icon: "chart" }] },
      { title: "School", links: [{ href: "/branches", label: "Branches", icon: "pin" }, ...(off.includes("ANNOUNCEMENTS") ? [] : [{ href: "/announcements", label: "Announcements", icon: "megaphone" } as const]), { href: "/website", label: "Website", icon: "globe" }, ...(noContent ? [] : [{ href: "/lesson-cards", label: "Lesson cards", icon: "book" } as const]), { href: "/policies", label: "Policies", icon: "file" }, { href: "/settings", label: "Settings", icon: "sliders" }] },
      { title: "System", links: [{ href: "/activity", label: "Activity", icon: "clock" }, { href: "/security", label: "Security", icon: "shield" }, { href: "/checklist", label: "Project", icon: "list" }] },
    ]} foot={<><form action={logout}><button className="quiet">Log out</button></form><form action={logoutAll}><button className="link">Log out everywhere</button></form></>}>{children}</Frame>
  );
}
