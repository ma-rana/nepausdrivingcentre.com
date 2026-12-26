// The frame and the small parts that all three portals share. `look` keeps them easy to tell apart.
import type { ReactNode } from "react";
import { Nav, type NavGroup } from "./frame-nav";

export function Frame({ look, brand, side, who, groups, foot, children }: { look: "school" | "guard" | "svc"; brand: string; side: string; who: ReactNode; groups: NavGroup[]; foot: ReactNode; children: ReactNode }) {
  return (
    <div className={`frame ${look}`}>
      <a className="skip" href="#main">Skip to the page</a>
      <aside><div className="brand"><Mark text={brand} /><p>{brand}<span>{side}</span></p></div><Nav groups={groups} /><div className="who">{who}{foot}</div></aside>
      <main id="main">{children}</main>
    </div>
  );
}
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
export const Mark = ({ text }: { text: string }) => <span className="mark" aria-hidden="true">{initials(text)}</span>;
export const Person = ({ name, children }: { name: string; children?: ReactNode }) => <span className="person"><span className="avatar" aria-hidden="true">{initials(name)}</span><span>{children ?? name}</span></span>;

const ICON = { good: "✓", warn: "!", bad: "✕", plain: "–" } as const;
export type Tone = keyof typeof ICON;
/** A state always has a sign and a word, never only a colour. */
export const Badge = ({ tone, children }: { tone: Tone; children: ReactNode }) => <span className={tone === "plain" ? "badge" : `badge ${tone}`}><span aria-hidden="true">{ICON[tone]}</span>{children}</span>;
export const Head = ({ title, about, children }: { title: ReactNode; about?: ReactNode; children?: ReactNode }) => <div className="head"><div><h1>{title}</h1>{about && <p className="soft">{about}</p>}</div>{children && <div className="row">{children}</div>}</div>;
export const Tile = ({ label, value, of, note, href, children }: { label: string; value: ReactNode; of?: string; note?: ReactNode; href?: string; children?: ReactNode }) => (
  <section className="tile"><h2>{href ? <a href={href}>{label}</a> : label}</h2><p className="big">{value}{of && <small> {of}</small>}</p>{children}{note && <p className="soft">{note}</p>}</section>
);
export function Meter({ used, max }: { used: number; max: number }) {
  return <meter min={0} max={Math.max(max, 1)} high={max * 0.8} low={max * 0.8} optimum={0} value={used} aria-label={`${used} of ${max} used`} />;
}
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><p><strong>{title}</strong></p>{children}</div>;

/** One measure over time, so one colour and no legend. Each column shows its number; the list below it is for screen readers. */
export function Columns({ items, unit }: { items: { label: string; value: number }[]; unit: string }) {
  const W = 560, H = 190, top = 24, base = 160, max = Math.max(1, ...items.map((i) => i.value)), step = W / items.length, wide = Math.min(38, step - 14);
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        {[0.5, 1].map((f) => <line key={f} className="gridline" x1="0" x2={W} y1={base - (base - top) * f} y2={base - (base - top) * f} />)}
        {items.map((i, n) => {
          const h = (i.value / max) * (base - top), x = n * step + (step - wide) / 2, r = Math.min(4, h);
          return (
            <g key={n} className="col"><title>{`${i.label}: ${i.value} ${unit}`}</title><rect className="hit" x={n * step} y="0" width={step} height={H} />
              {h > 0 && <path d={`M${x} ${base}v${-(h - r)}q0 ${-r} ${r} ${-r}h${wide - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`} />}
              <text className="val" x={x + wide / 2} y={base - h - 7}>{i.value}</text><text x={x + wide / 2} y={base + 20}>{i.label}</text></g>
          );
        })}
        <line className="axis" x1="0" x2={W} y1={base} y2={base} />
      </svg>
      <ul className="sr">{items.map((i, n) => <li key={n}>{i.label}: {i.value} {unit}</li>)}</ul>
    </figure>
  );
}
