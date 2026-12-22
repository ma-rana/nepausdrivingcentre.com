// Every endpoint needs exactly one of @Public, @LoggedIn or @Allow. Without one, nobody gets in.
import {
  createParamDecorator, Inject, Injectable, SetMetadata, type CanActivate, type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { scopeFor, type Audience, type Permission, type SchoolRole, type Scope } from "@lms/shared";
import type { Request } from "express";
import { AppError, notAllowed, notLoggedIn } from "../core/errors";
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

type Rule = { kind: "public" } | { kind: "loggedIn" } | { kind: "allow"; permission: Permission };
export const RULE = "access-rule";
export const Public = () => SetMetadata(RULE, { kind: "public" } satisfies Rule);
export const LoggedIn = () => SetMetadata(RULE, { kind: "loggedIn" } satisfies Rule);
export const Allow = (permission: Permission) => SetMetadata(RULE, { kind: "allow", permission } satisfies Rule);

export const Who = createParamDecorator((_: unknown, ctx: ExecutionContext): Principal => {
  const principal = ctx.switchToHttp().getRequest<Request & { principal?: Principal }>().principal;
  if (!principal) throw notLoggedIn();
  return principal;
});

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(Sessions) private readonly sessions: Sessions,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.getAllAndOverride<Rule | undefined>(RULE, [ctx.getHandler(), ctx.getClass()]);
    if (!rule) throw new AppError(403, "NOT_ALLOWED", "This endpoint has no access rule");
    if (rule.kind === "public") return true;

    const req = ctx.switchToHttp().getRequest<Request & { principal?: Principal }>();
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? "")?.[1];
    const session = token ? await this.sessions.check(token) : null;
    if (!session) throw notLoggedIn();

    const scope = rule.kind === "allow" ? scopeFor(session.role, rule.permission) : "OWN";
    if (scope === "NONE") throw notAllowed();
    if (session.paused && rule.kind === "allow" && req.method !== "GET") {
      throw new AppError(403, "SCHOOL_PAUSED", "Changes are not available right now");
    }
    req.principal = { ...session, scope };
    return true;
  }
}
