"use client";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Icon, type IconName } from "./icons";

export type NavGroup = { title?: string; links: { href: string; label: string; icon: IconName }[] };
/** The longest address that fits is the page we are on: /students/new belongs to /students. */
export function Nav({ groups }: { groups: NavGroup[] }) {
  const path = usePathname().replace(/^\/(owner|admin|service)(?=\/|$)/, "") || "/", [open, setOpen] = useState(false);
  const here = groups.flatMap((g) => g.links.map((l) => l.href)).filter((h) => path === h || (h !== "/" && path.startsWith(`${h}/`))).sort((a, b) => b.length - a.length)[0];
  return (
    <>
      <button type="button" className="menu" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}><Icon name="menu" />Menu</button>
      <nav id="menu" aria-label="Pages" className={open ? "open" : undefined}>{groups.map((g, n) => (
        <div key={n}>{g.title && <p>{g.title}</p>}{g.links.map((l) => <a key={l.href} href={l.href} aria-current={l.href === here ? "page" : undefined}><Icon name={l.icon} />{l.label}</a>)}</div>))}
      </nav>
    </>
  );
}
