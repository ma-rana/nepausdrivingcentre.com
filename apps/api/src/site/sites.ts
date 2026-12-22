import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { SiteInfo, WebsiteBranch, WebsiteTeam } from "@lms/shared";
import { Database, ENV, type Tx } from "../core/database";
import type { Env } from "../env";
import { makeSite, PLAIN_TEXT, SiteText } from "./pages";

export const TEAM = "websiteTeam";
export const hoursOf = (json: unknown) => WebsiteBranch.shape.hours.safeParse(json).data ?? [];
const CONTENT = fileURLToPath(new URL("../../content/sites", import.meta.url)), KEEP = 5;

@Injectable()
export class Sites {
  /** Tests use their own folder with texts. */
  content = CONTENT;
  private readonly log = new Logger("Website");
  constructor(@Inject(ENV) private readonly env: Env, @Inject(Database) private readonly db: Database) {}

  async team(tx: Tx, schoolId: string): Promise<string[]> {
    const row = await tx.setting.findFirst({ where: { schoolId, scope: "SCHOOL", name: TEAM } });
    return WebsiteTeam.shape.instructorIds.safeParse(row?.value).data ?? [];
  }
  /** `SiteInfo` lists every field that may leave. */
  async info(schoolId: string, name: string) {
    return SiteInfo.parse(await this.db.inSchool(schoolId, async (tx) => {
      const visible = await this.team(tx, schoolId), now = new Date();
      const branches = await tx.branch.findMany({ where: { schoolId, status: "ACTIVE" }, orderBy: { name: "asc" }, include: { products: { where: { visible: true, OR: [{ availableFrom: null }, { availableFrom: { lte: now } }] }, orderBy: [{ type: "asc" }, { position: "asc" }, { id: "asc" }] } } });
      const people = await tx.instructor.findMany({ where: { schoolId, id: { in: visible }, user: { status: "ACTIVE" } }, include: { user: { select: { name: true } }, branch: true }, orderBy: { id: "asc" } });
      const policies = await tx.policyDocument.findMany({ where: { schoolId, publishedAt: { not: null } }, include: { branch: true }, orderBy: { version: "desc" } }), seen = new Set<string>();
      return {
        name, branches: branches.map((b) => ({ ...b, hours: hoursOf(b.openingHours) })), team: people.map((i) => ({ name: i.user.name, branch: i.branch.name, bio: i.bio, languages: i.languages })),
        policies: policies.filter((p) => { const k = `${p.type}:${p.branchId}`; return !seen.has(k) && seen.add(k); }).map((p) => ({ type: p.type, branch: p.branch?.name ?? null, body: p.body, publishedAt: p.publishedAt!.toISOString() })),
      };
    }));
  }

  /**
   * Every few minutes: builds each website whose information or text has changed. Comparing the result finds every
   * change, also a price that starts today, without a job at each place that could change something.
   */
  async run(): Promise<void> {
    if (!this.env.SITES_DIR) return;
    const schools = await this.db.platform.school.findMany({ where: { ownDomain: { not: null }, status: { not: "CLOSED" } }, select: { id: true, name: true, subdomain: true, ownDomain: true } });
    const failed: string[] = [];
    for (const s of schools) {
      try {
        await this.build(s.id, s.name, s.subdomain, s.ownDomain!);
      } catch (e) {
        failed.push(s.subdomain);
        this.log.error(`The website of ${s.subdomain} was not built, the last version stays: ${e instanceof Error ? e.name : "error"}`);
      }
    }
    if (failed.length) throw new Error(`Not built: ${failed.join(", ")}`);
  }
  async build(schoolId: string, name: string, subdomain: string, domain: string): Promise<boolean> {
    if (!/^[a-z0-9.-]+$/.test(domain) || !/^[a-z0-9-]+$/.test(subdomain) || domain.includes("..")) throw new Error("Unsafe address");
    const texts = join(this.content, subdomain), read = async (file: string) => (existsSync(join(texts, file)) ? readFile(join(texts, file), "utf8") : null), own = await read("text.json"), qr = (await read("qr.svg")) ?? undefined;
    const files = makeSite(await this.info(schoolId, name), own ? SiteText.parse(JSON.parse(own)) : PLAIN_TEXT, domain, { qr });
    const hash = createHash("sha256").update(JSON.stringify([...files])).digest("hex").slice(0, 16), home = resolve(this.env.SITES_DIR!, domain), releases = join(home, "releases"), current = join(home, "current"), mark = join(home, "built");
    if (existsSync(current) && (await readFile(mark, "utf8").catch(() => "")) === hash) return false;

    const release = `${new Date().toISOString().replace(/\D/g, "").slice(0, 17)}-${hash}`, folder = join(releases, release);
    await mkdir(folder, { recursive: true });
    for (const [file, content] of files) await writeFile(join(folder, file), content);
    // The switch is one rename: a visitor sees the old website or the new one, never half of each.
    const next = join(home, "next");
    await rm(next, { force: true });
    if (process.platform === "win32") { // development only: Windows cannot replace a link in one step
      await symlink(folder, next, "junction");
      await rm(current, { force: true });
    } else await symlink(join("releases", release), next);
    await rename(next, current);
    await writeFile(mark, hash);
    for (const old of (await readdir(releases)).sort().slice(0, -KEEP)) await rm(join(releases, old), { recursive: true });
    this.log.log(`New website for ${subdomain}`);
    return true;
  }
}
