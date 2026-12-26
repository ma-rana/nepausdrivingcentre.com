import { Inject, Injectable } from "@nestjs/common";
import type { SchoolLocator } from "@lms/shared";
import { Database, ENV } from "../core/database";
import { AppError } from "../core/errors";
import type { Env } from "../env";

@Injectable()
export class Schools {
  constructor(@Inject(Database) private readonly db: Database, @Inject(ENV) private readonly env: Env) {}

  /** Finds the school being logged in to. This is a place to look, not a permission. */
  async find(locator: SchoolLocator) {
    const school = await this.db.platform.school.findFirst({
      where: "id" in locator ? { id: locator.id } : this.byHost(locator.host),
      select: { id: true, name: true, status: true, ownDomain: true },
    });
    if (!school || school.status === "CLOSED") throw new AppError(404, "SCHOOL_NOT_FOUND", "School not found");
    return { ...school, ownDomain: school.ownDomain !== null };
  }

  private byHost(hostHeader: string) {
    const host = hostHeader.toLowerCase().replace(/:\d+$/, "");
    const suffix = `.${this.env.PLATFORM_DOMAIN}`;
    if (host.endsWith(suffix)) return { subdomain: host.slice(0, -suffix.length) };
    return { ownDomain: host.replace(/^portal\./, "") };
  }

  /** The address in emails: the school's own portal, or its Topsolves address until it has one. */
  portalUrl(school: { subdomain: string; ownDomain: string | null }, path: string): string {
    const host = school.ownDomain ? `portal.${school.ownDomain}` : `${school.subdomain}.${this.env.PLATFORM_DOMAIN}`;
    return this.env.NODE_ENV === "production" ? `https://${host}${path}` : `http://${host}:${this.env.WEB_PORT}${path}`;
  }
}
