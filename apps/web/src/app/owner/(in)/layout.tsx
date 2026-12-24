import type { ReactNode } from "react";
import { logout, logoutAll } from "../../../lib/actions";
import { me } from "../../../lib/api";

export default async function Layout({ children }: { children: ReactNode }) {
  const { name, school } = await me();
  return (
    <>
      <header><div>
        <strong>{school.name}</strong>
        <nav><a href="/">Home</a><a href="/calendar">Calendar</a><a href="/students">Students</a><a href="/instructors">Instructors</a><a href="/reports">Reports</a><a href="/packages">Packages</a><a href="/payments">Payments</a><a href="/branches">Branches</a><a href="/announcements">Announcements</a><a href="/website">Website</a><a href="/lesson-cards">Lesson cards</a><a href="/settings">Settings</a><a href="/policies">Policies</a><a href="/activity">Activity</a><a href="/security">Security</a><a href="/checklist">Project</a></nav>
        <span className="soft">{name}</span>
        <form action={logout}><button className="quiet">Log out</button></form>
        <form action={logoutAll}><button className="quiet">Log out everywhere</button></form>
      </div></header>
      <main>{children}</main>
    </>
  );
}
