import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeSite, PLAIN_TEXT, SiteText } from "../src/site/pages";
import { Sites } from "../src/site/sites";
import { a, api, call, inA, useLessons, x } from "./lessons";

const info = { name: "Safe <Drive>", team: [], policies: [], branches: [{ name: "North", city: "Perth", state: "WA", phone: "0400 000 000", email: null, address: null, hours: [{ weekday: 1, open: "08:00", close: "17:30" }], areas: ["Morley"], products: [{ type: "PACKAGE" as const, name: "Ten </script><script>alert(1)</script>", description: null, priceCents: 50_000, minutes: 600 }] }] };

describe("the pages", () => {
  it("escape every word, and hold no script", () => {
    const files = makeSite(info, { ...PLAIN_TEXT, tagline: "Learn <b>now</b>" }, "drive.example");
    for (const [file, text] of files) if (file.endsWith(".html")) {
      expect(text, file).not.toMatch(/<script(?! type="application\/ld\+json")|<b>|<Drive>|onerror=/);
      for (const [, json] of text.matchAll(/ld\+json">(.*?)<\/script>/g)) expect(() => JSON.parse(json!)).not.toThrow();
    }
    expect(files.get("perth.html")).toContain("8 am to 5:30 pm");
    expect(files.get("index.html")).toContain("coming soon");
    expect(files.get("sitemap.xml")).toContain("https://drive.example/perth");
  });
  it("every link inside the site leads to a page", () => {
    const two = { ...info, branches: [info.branches[0]!, { ...info.branches[0]!, name: "South" }, { ...info.branches[0]!, city: "About", name: "About" }] }, files = makeSite(two, PLAIN_TEXT, "drive.example");
    for (const text of files.values()) for (const [, path] of text.matchAll(/(?:href|src)="\/([^"#]*)[^"]*"/g)) expect(files.has(path === "" ? "index.html" : /\.\w+$/.test(path!) ? path! : `${path}.html`), path).toBe(true);
    expect([...files.keys()].filter((f) => f.endsWith(".html"))).toHaveLength(7 + 3);
  });
  it("shows the stores only after the release, and refuses a strange address or colour", () => {
    const text = { ...PLAIN_TEXT, appStore: "https://apps.apple.com/app/id1" };
    expect(makeSite(info, text, "d.example", { qr: "<svg/>" }).get("app.html")).toMatch(/Get it for iPhone[\s\S]*qr\.svg/);
    expect(SiteText.safeParse({ ...text, appStore: "javascript:alert(1)" }).success).toBe(false);
    expect(SiteText.safeParse({ ...text, colours: { main: "red;}", onMain: "#ffffff" } }).success).toBe(false);
  });
  it("the text files of the schools are correct", async () => {
    const root = new URL("../content/sites/", import.meta.url);
    for (const school of await readdir(root)) expect(SiteText.safeParse(JSON.parse(await readFile(new URL(`${school}/text.json`, root), "utf8"))).success, school).toBe(true);
  });
});

describe("building", () => {
  useLessons();
  let dir: string, sites: Sites, domain: string, subdomain: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "lms-sites-"));
    sites = api.app.get(Sites);
    (sites as any).env = { ...(sites as any).env, SITES_DIR: join(dir, "out") };
    sites.content = join(dir, "texts");
    ({ ownDomain: domain, subdomain } = (await api.db.platform.school.findUniqueOrThrow({ where: { id: a.schoolId }, select: { ownDomain: true, subdomain: true } })) as { ownDomain: string; subdomain: string });
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));
  const build = () => sites.build(a.schoolId, "School A", subdomain, domain), page = (f = "pricing.html") => readFile(join(dir, "out", domain, "current", f), "utf8");

  it("a new price is on the website after the next run, and no change builds nothing", async () => {
    expect(await build()).toBe(true);
    expect(await page()).toContain("A$500.00");
    expect(await build()).toBe(false);
    const { id: _, type: _t, branchId: _b, ...fields } = (await call("GET", "/products")).body.items.find((p: any) => p.id === x.pack);
    await call("PUT", `/products/${x.pack}`, { ...fields, priceCents: 61_000 });
    expect(await build()).toBe(true);
    expect(await page()).toContain("A$610.00");
    expect(await page("perth.html")).not.toContain("A$500.00");
  });
  it("a mistake in the text leaves the last good website online", async () => {
    await build();
    const before = await realpath(join(dir, "out", domain, "current"));
    await mkdir(join(sites.content, subdomain), { recursive: true });
    await writeFile(join(sites.content, subdomain, "text.json"), '{ "tagline": 1 }');
    await expect(build()).rejects.toThrow();
    expect(await realpath(join(dir, "out", domain, "current"))).toBe(before);
    expect(await page()).toContain("A$500.00");
  });
  it("keeps the last five versions, and never writes outside its folder", async () => {
    for (let n = 1; n <= 7; n++) { await inA((tx) => tx.product.updateMany({ where: { schoolId: a.schoolId, id: x.pack }, data: { priceCents: n * 1000 } })); await build(); }
    expect(await readdir(join(dir, "out", domain, "releases"))).toHaveLength(5);
    expect(await page()).toContain("A$70.00");
    await expect(sites.build(a.schoolId, "x", subdomain, "../../etc")).rejects.toThrow("Unsafe");
  });
});
