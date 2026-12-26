// The public website as plain files: no login, no scripts, no tracking. Everything comes from the public answer
// (SiteInfo) and one text file for each school, and every word of it is escaped.
import { formatAud, POLICY_NAME, type SiteInfo } from "@lms/shared";
import { z } from "zod";

const Colour = z.string().regex(/^#[0-9a-f]{6}$/i), Para = z.string().min(1).max(2000), Store = z.url().startsWith("https://").nullable();
export const SiteText = z.strictObject({
  tagline: z.string().min(5).max(120), intro: Para, points: z.array(z.strictObject({ title: z.string().max(80), text: Para })).max(6), about: z.array(Para).max(10),
  faq: z.array(z.strictObject({ q: z.string().max(200), a: Para })).max(20), colours: z.strictObject({ main: Colour, onMain: Colour }), appStore: Store, playStore: Store,
});
export type SiteText = z.output<typeof SiteText>;
type Info = z.output<typeof SiteInfo>;
type Branch = Info["branches"][number];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const paras = (text: string) => text.split(/\n\s*\n/).filter((p) => p.trim()).map((p) => `<p>${esc(p.trim()).replace(/\n/g, "<br>")}</p>`).join("");
const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "branch";
const tel = (phone: string) => `<a href="tel:${esc(phone.replace(/[^\d+]/g, ""))}">${esc(phone)}</a>`;
const mail = (email: string) => `<a href="mailto:${esc(email)}">${esc(email)}</a>`;
const list = (items: string[], cls = "") => `<ul${cls && ` class="${cls}"`}>${items.map((i) => `<li>${i}</li>`).join("")}</ul>`;
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const time = (t: string) => { const [h, m] = t.split(":").map(Number) as [number, number]; return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`; };
const and = (l: string[]) => (l.length < 2 ? (l[0] ?? "") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);

const CSS = (c: SiteText["colours"]) => `:root{color-scheme:light;--main:${c.main};--on:${c.onMain};--ink:#141b2b;--soft:#586175;--line:#e2e6ee;--tint:#f4f6fb}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:5rem}body{margin:0;font:17px/1.65 Inter,"Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,Roboto,sans-serif;color:var(--ink);background:#fff;-webkit-font-smoothing:antialiased}
a{color:var(--main);text-underline-offset:.2em}:focus-visible{outline:3px solid var(--main);outline-offset:3px;border-radius:4px}h1,h2,h3{line-height:1.15;text-wrap:balance;letter-spacing:-.02em}h1{font-size:clamp(2.1rem,5.5vw,3.6rem);margin:0 0 1rem}h2{font-size:clamp(1.5rem,3vw,2.1rem);margin:0 0 1.4rem}h3{font-size:1.2rem;margin:0 0 .5rem;letter-spacing:-.01em}
.wrap{max-width:72rem;margin:0 auto;padding:0 1.25rem}header{position:sticky;top:0;z-index:5;background:#fffffff2;border-bottom:1px solid var(--line)}header .wrap{display:flex;flex-wrap:wrap;gap:.2rem 1.4rem;align-items:center;padding-block:.8rem}header strong{margin-right:auto;font-size:1.15rem;letter-spacing:-.01em}header strong a{color:inherit;text-decoration:none}nav{display:flex;flex-wrap:wrap;gap:.2rem .3rem}nav a{color:var(--ink);text-decoration:none;padding:.5rem .8rem;border-radius:8px}nav a:hover{background:var(--tint)}nav a[aria-current]{font-weight:600;color:var(--main);background:var(--tint)}
.hero{position:relative;overflow:hidden;background:var(--main);color:var(--on)}.hero .wrap{position:relative;display:grid;align-content:center;min-height:min(38rem,78vh);padding-block:4rem 9rem}.hero h1{max-width:15ch}.hero p{font-size:1.2rem;max-width:34rem;margin:0 0 1rem}.hero a{color:inherit}.hero svg{position:absolute;inset:auto 0 0;width:100%;height:60%}
.sun{fill:#ffc24b}.far{fill:var(--on);opacity:.12}.near{fill:var(--on);opacity:.2}.road{fill:#0c1838}.dash{fill:none;stroke:#fff;stroke-width:3;stroke-dasharray:12 12}@media(max-width:48rem){.hero .wrap{min-height:32rem;padding-block:2.6rem 11rem}.hero svg{height:11rem}.sun{display:none}}
section{padding:clamp(2.6rem,6vw,4.5rem) 0}section.tint{background:var(--tint)}.button{display:inline-block;padding:.85rem 1.4rem;border-radius:11px;font-weight:600;text-decoration:none;background:var(--main);color:var(--on)!important}.button:hover{filter:brightness(1.08)}.hero .button{background:var(--on);color:var(--main)!important}.row{display:flex;flex-wrap:wrap;gap:.8rem;margin-top:1.4rem;align-items:center}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,17rem),1fr));gap:1.4rem}.box,.price{padding:1.6rem;border:1px solid var(--line);border-radius:16px;background:#fff;box-shadow:0 4px 18px #141b2b0a}.box p:last-child,.price p:last-child{margin-bottom:0}.price strong{display:block;margin:.2rem 0 .1rem;font-size:2.2rem;letter-spacing:-.03em}.soft{color:var(--soft)}
ul.plain{list-style:none;padding:0;margin:0}ul.plain li{padding:.6rem 0;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;gap:1rem}ul.plain li:last-child{border:0}.text{max-width:46rem}details{border-bottom:1px solid var(--line);padding:1rem 0}summary{cursor:pointer;font-weight:600;font-size:1.05rem}
footer{border-top:1px solid var(--line);padding:2.4rem 0;color:var(--soft)}img{max-width:100%;height:auto}@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
`;
/** Drawn here, so the website loads nothing from anywhere else. The classes above give it the school's colours. */
const ROAD = '<svg viewBox="0 0 1200 420" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><circle class="sun" cx="930" cy="130" r="70"/><path class="far" d="M0 250q180-90 380-40t360-30 460 40v200H0z"/><path class="near" d="M0 310q280-80 600-30t600-30v170H0z"/><path class="road" d="M690 420C710 375 860 360 838 325 818 296 762 302 764 272h4c4 24 92 16 122 50 38 42-46 56-14 98z"/><path class="dash" d="M782 412c14-32 92-50 82-82-8-22-52-26-76-40"/></svg>';

/** Every file of the website. Throws when something needed is missing: then the last good version stays online. */
export function makeSite(info: Info, text: SiteText, domain: string, files: { qr?: string } = {}): Map<string, string> {
  if (!info.branches.length) throw new Error("A website needs at least one open branch");
  const out = new Map<string, string>(), base = `https://${domain}`, cities = [...new Set(info.branches.map((b) => b.city))], phone = info.branches.find((b) => b.phone)?.phone, released = !!(text.appStore || text.playStore);
  const name = esc(info.name), where = esc(and(cities)), used = new Set<string>(["index", "pricing", "about", "app", "contact", "policies", "404"]);
  const pageOf = new Map(info.branches.map((b) => { let s = slug(b.city); if (used.has(s)) s = slug(`${b.city} ${b.name}`); for (let n = 2; used.has(s); n++) s = `${slug(b.name)}-${n}`; used.add(s); return [b, s] as const; }));
  const NAV: [string, string][] = [["pricing", "Prices"], ["about", "About"], ["app", "Get the app"], ["contact", "Contact"]];

  const page = (path: string, title: string, description: string, body: string, data?: object) => out.set(`${path}.html`, `<!doctype html>
<html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><meta name="description" content="${esc(description)}">${path === "404" ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${base}/${path === "index" ? "" : path}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:type" content="website">`}<link rel="stylesheet" href="/style.css">${data ? `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>` : ""}</head>
<body><header><div class="wrap"><strong><a href="/">${name}</a></strong><nav aria-label="Pages">${NAV.map(([p, n]) => `<a href="/${p}"${p === path ? ' aria-current="page"' : ""}>${n}</a>`).join("")}</nav></div></header>
<main>${body}</main>
<footer><div class="wrap">${name}${phone ? ` · ${tel(phone)}` : ""} · <a href="/policies">Policies</a> · <a href="/policies#delete-account">Delete your account</a></div></footer></body></html>
`);
  const section = (inner: string, tint = false) => `<section${tint ? ' class="tint"' : ""}><div class="wrap">${inner}</div></section>`;
  const stores = [text.appStore && `<a class="button" href="${esc(text.appStore)}">Get it for iPhone</a>`, text.playStore && `<a class="button" href="${esc(text.playStore)}">Get it for Android</a>`].filter(Boolean).join("");
  const start = released ? `<div class="row">${stores}</div>` : `<p>Our app is coming soon.${phone ? ` Call ${tel(phone)} to book.` : " Contact us to book."}</p>`;
  const prices = (b: Branch) => (b.products.length ? `<div class="grid">${b.products.map((p) => `<div class="price"><h3>${esc(p.name)}</h3><strong>${formatAud(p.priceCents)}</strong>${p.minutes ? `<span class="soft">${p.minutes % 60 ? `${p.minutes} minutes` : `${p.minutes / 60} ${p.minutes === 60 ? "hour" : "hours"}`} of lessons</span>` : ""}${p.description ? paras(p.description) : ""}</div>`).join("")}</div>` : `<p>Please ask us for the prices.</p>`);
  const contact = (b: Branch) => list([b.phone && `<span>Phone</span>${tel(b.phone)}`, b.email && `<span>Email</span>${mail(b.email)}`, b.address && `<span>Address</span><span>${esc(b.address)}</span>`].filter((x): x is string => !!x), "plain");
  const opening = (b: Branch) => (b.hours.length ? list(DAYS.map((d, n) => { const h = b.hours.find((x) => x.weekday === n + 1); return `<span>${d}</span><span>${h ? `${time(h.open)} to ${time(h.close)}` : "Closed"}</span>`; }), "plain") : "");
  const business = (b: Branch) => ({
    "@context": "https://schema.org", "@type": "DrivingSchool", name: info.name, url: `${base}/${pageOf.get(b)}`, areaServed: b.areas.length ? b.areas : b.city, ...(b.phone ? { telephone: b.phone } : {}), ...(b.email ? { email: b.email } : {}),
    address: { "@type": "PostalAddress", addressLocality: b.city, addressRegion: b.state, addressCountry: "AU", ...(b.address ? { streetAddress: b.address } : {}) }, ...(b.hours.length ? { openingHoursSpecification: b.hours.map((h) => ({ "@type": "OpeningHoursSpecification", dayOfWeek: DAYS[h.weekday - 1], opens: h.open, closes: h.close })) } : {}),
  });

  page("index", `${info.name}: driving lessons in ${and(cities)}`, `${text.tagline} Driving lessons in ${and(cities)}.`,
    `<div class="hero"><div class="wrap"><h1>${esc(text.tagline)}</h1>${paras(text.intro)}${start}</div>${ROAD}</div>`
    + section(`<div class="grid">${text.points.map((p) => `<div class="box"><h3>${esc(p.title)}</h3>${paras(p.text)}</div>`).join("")}</div>`)
    + section(`<h2>Where we teach</h2><div class="grid">${info.branches.map((b) => `<div class="box"><h3><a href="/${pageOf.get(b)}">Driving lessons in ${esc(b.city)}</a></h3>${b.areas.length ? `<p>${esc(b.areas.slice(0, 8).join(", "))}${b.areas.length > 8 ? " and more" : ""}</p>` : ""}</div>`).join("")}</div>`, true), business(info.branches[0]!));
  page("pricing", `Prices: ${info.name}`, `Prices for driving lessons, packages and driving tests in ${and(cities)}.`, section(`<h1>Prices</h1><p class="soft">In Australian dollars.</p>`) + info.branches.map((b, n) => section(`<h2>${esc(b.city)}</h2>${prices(b)}`, n % 2 === 0)).join(""));
  for (const b of info.branches) {
    page(pageOf.get(b)!, `Driving lessons in ${b.city}: ${info.name}`, `Driving lessons in ${b.city}, ${b.state}. Prices, opening hours and areas.`,
      section(`<h1>Driving lessons in ${esc(b.city)}</h1>${b.areas.length ? `<p>We teach in ${esc(and(b.areas))}.</p>` : ""}${start}`) + section(`<h2>Prices</h2>${prices(b)}`, true) + section(`<div class="grid"><div class="box"><h2>Contact</h2>${contact(b)}</div>${b.hours.length ? `<div class="box"><h2>Opening hours</h2>${opening(b)}</div>` : ""}</div>`), business(b));
  }
  page("about", `About ${info.name}`, `Who we are, and the instructors who teach in ${and(cities)}.`, section(`<div class="text"><h1>About us</h1>${text.about.map(paras).join("")}</div>`)
    + (info.team.length ? section(`<h2>Our instructors</h2><div class="grid">${info.team.map((t) => `<div class="box"><h3>${esc(t.name)}</h3><p class="soft">${esc([t.branch, ...t.languages].join(" · "))}</p>${t.bio ? paras(t.bio) : ""}</div>`).join("")}</div>`, true) : ""));
  page("app", `Get the app: ${info.name}`, "Book and move driving lessons, see your progress and your lesson time in the app.",
    section(`<h1>Get the app</h1><p>Book a lesson, move it, and see your progress and the lesson time you have left.</p>${start}${released && files.qr ? '<p>On a computer? Scan this with your phone.</p><img src="/qr.svg" width="200" height="200" alt="Code that opens the app page on your phone">' : ""}`));
  page("contact", `Contact ${info.name}`, `Phone, email and opening hours in ${and(cities)}, and common questions.`, section(`<h1>Contact</h1><div class="grid">${info.branches.map((b) => `<div class="box"><h2>${esc(b.city)}</h2>${contact(b)}${b.hours.length ? `<h3>Opening hours</h3>${opening(b)}` : ""}</div>`).join("")}</div>`)
    + (text.faq.length ? section(`<h2>Common questions</h2><div class="text">${text.faq.map((f) => `<details><summary>${esc(f.q)}</summary>${paras(f.a)}</details>`).join("")}</div>`, true) : ""));
  const email = info.branches.find((b) => b.email)?.email;
  page("policies", `Policies: ${info.name}`, "Terms, privacy, changes and cancellations, and how to delete your account.", section(`<div class="text"><h1>Policies</h1>${info.policies.length ? info.policies.map((p) => `<h2>${esc(POLICY_NAME[p.type])}${p.branch ? ` (${esc(p.branch)})` : ""}</h2>${paras(p.body)}`).join("") : "<p>We will publish our policies here before the app opens.</p>"}
<h2 id="delete-account">Delete your account</h2><p>In the app, open <strong>Profile</strong> and choose <strong>Delete my account</strong>. The app shows what will be deleted, what we must keep by law, such as invoices, and what happens to lessons you have paid for.</p><p>Without the app${email ? `, write to ${mail(email)}` : ", contact us"} from the email address of your account.</p></div>`));
  page("404", `Page not found: ${info.name}`, "This page does not exist.", section(`<h1>This page does not exist</h1><p><a href="/">Go to the start page</a></p>`));
  out.set("style.css", CSS(text.colours));
  if (files.qr) out.set("qr.svg", files.qr);
  const paths = [...out.keys()].filter((k) => k.endsWith(".html") && k !== "404.html").map((k) => k.replace(/\.html$/, "")).map((p) => (p === "index" ? "" : p));
  out.set("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((p) => `<url><loc>${base}/${p}</loc></url>`).join("")}</urlset>\n`);
  out.set("robots.txt", `User-agent: *\nAllow: /\nSitemap: ${base}/sitemap.xml\n`);
  return out;
}
/** Used until a school has its own text file. */
export const PLAIN_TEXT: SiteText = { tagline: "Learn to drive with your own instructor.", intro: "Private lessons, booked at a time that suits you.", points: [], about: ["We teach people to drive safely and with confidence."], faq: [], colours: { main: "#1f4fbf", onMain: "#ffffff" }, appStore: null, playStore: null };
