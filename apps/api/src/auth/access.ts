// Every endpoint needs exactly one of @Public, @LoggedIn or @Allow. Without one, nobody gets in.
import {
  createParamDecorator, Inject, Injectable, SetMetadata, type CanActivate, type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { scopeFor, type Audience, type Permission, type SchoolRole, type Scope } from "@lms/shared";
import type { Request } from "express";
import { AppError, notAllowed, notLoggedIn } from "../core/errors";
import { AdminAuth, type AdminPrincipal } from "../admin/admin-auth";
import { Sessions } from "./sessions";

export interface Principal {
  userId: string;
  schoolId: string;
  role: SchoolRole;
  audience: Audience;
  familyId: string;
  /** The school is read-only. */
  paused: boolean;
  /** How much of the school this person may reach on THIS endpoint. Always use it in the query. */
  scope: Scope;
}

type Rule = { kind: "public" } | { kind: "loggedIn" } | { kind: "admin" } | { kind: "topsolves" } | { kind: "allow"; permission: Permission };
export const RULE = "access-rule";
export const Public = () => SetMetadata(RULE, { kind: "public" } satisfies Rule);
export const LoggedIn = () => SetMetadata(RULE, { kind: "loggedIn" } satisfies Rule);
/** Next to @Allow: it only reads, so it also works while the school is paused. */
const EVEN_PAUSED = "even-paused";
export const EvenPaused = () => SetMetadata(EVEN_PAUSED, true);
/** The security portal. Its logins open nothing else, and no other login opens it. */
export const AdminOnly = () => SetMetadata(RULE, { kind: "admin" } satisfies Rule);
/** The service portal of Topsolves. It never opens the owner portal, and has no student, booking or money pages. */
export const TopsolvesOnly = () => SetMetadata(RULE, { kind: "topsolves" } satisfies Rule);
export const Allow = (permission: Permission) => SetMetadata(RULE, { kind: "allow", permission } satisfies Rule);

export const Who = createParamDecorator((_: unknown, ctx: ExecutionContext): Principal => {
  const principal = ctx.switchToHttp().getRequest<Request & { principal?: Principal }>().principal;
  if (!principal) throw notLoggedIn();
  return principal;
});

export const WhichAdmin = createParamDecorator((_: unknown, ctx: ExecutionContext): AdminPrincipal => {
  const { admin } = ctx.switchToHttp().getRequest<Request & { admin?: AdminPrincipal }>();
  if (!admin) throw notLoggedIn();
  return admin;
});

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(AdminAuth) private readonly admins: AdminAuth,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.getAllAndOverride<Rule | undefined>(RULE, [ctx.getHandler(), ctx.getClass()]);
    if (!rule) throw new AppError(403, "NOT_ALLOWED", "This endpoint has no access rule");
    if (rule.kind === "public") return true;

    const req = ctx.switchToHttp().getRequest<Request & { principal?: Principal; admin?: AdminPrincipal }>();
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? "")?.[1];
    if (rule.kind === "admin" || rule.kind === "topsolves") {
      const admin = token ? await this.admins.check(token, rule.kind === "admin" ? "ADMIN_PORTAL" : "TOPSOLVES_PORTAL") : null;
      if (!admin) throw notLoggedIn();
      req.admin = admin;
      return true;
    }
    const session = token ? await this.sessions.check(token) : null;
    if (!session) throw notLoggedIn();

    const scope = rule.kind === "allow" ? scopeFor(session.role, rule.permission) : "OWN";
    if (scope === "NONE") throw notAllowed();
    if (session.paused && rule.kind === "allow" && req.method !== "GET" && !this.reflector.get<boolean | undefined>(EVEN_PAUSED, ctx.getHandler())) {
      throw new AppError(403, "SCHOOL_PAUSED", "Changes are not available right now");
    }
    req.principal = { ...session, scope };
    return true;
  }
}
