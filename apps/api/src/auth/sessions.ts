import { randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import type { Audience, Tokens } from "@lms/shared";
import { jwtVerify, SignJWT } from "jose";
import { Database, ENV, type Tx } from "../core/database";
import { notLoggedIn } from "../core/errors";
import { writeSecurityEvent } from "../core/records";
import type { Env } from "../env";
import type { Principal } from "./access";
import { hashToken, newToken, tokenSchool } from "./secrets";

/** A phone that lost the answer may send the old refresh token again within this time. */
const RETRY_MS = 20_000;
const SCHOOL_AUDIENCES: readonly Audience[] = ["SCHOOL_APP", "OWNER_PORTAL"];
const CHALLENGE = "TWO_STEP_CHALLENGE", NEW_PHONE = "TWO_STEP_NEW_PHONE", TRUSTED = "TRUSTED_DEVICE", TRUST_DAYS = 30;

export interface Challenge {
  userId: string;
  schoolId: string;
  audience: Audience;
  /** Of the password at that moment. After a new password or a reset, a half-finished login is worth nothing. */
  stamp: string;
}

@Injectable()
export class Sessions {
  private readonly key: Uint8Array;

  constructor(@Inject(ENV) private readonly env: Env, @Inject(Database) private readonly db: Database) {
    this.key = new TextEncoder().encode(env.ACCESS_TOKEN_SECRET);
  }

  private sign(claims: Record<string, string>, audience: string, subject: string, expires: Date) {
    return new SignJWT(claims).setProtectedHeader({ alg: "HS256" }).setIssuer("lms")
      .setAudience(audience).setSubject(subject).setIssuedAt().setExpirationTime(expires).sign(this.key);
  }

  private async read(token: string, audience: string | string[]) {
    try {
      return (await jwtVerify(token, this.key, { issuer: "lms", audience, algorithms: ["HS256"] })).payload;
    } catch {
      return null;
    }
  }

  async create(
    tx: Tx,
    user: { id: string; schoolId: string },
    o: { audience: Audience; device?: string | null; familyId?: string },
  ): Promise<Tokens> {
    const familyId = o.familyId ?? randomUUID();
    const refreshToken = newToken(user.schoolId);
    const refreshExpiresAt = new Date(Date.now() + this.env.REFRESH_TOKEN_DAYS * 86_400_000);
    const accessExpiresAt = new Date(Date.now() + this.env.ACCESS_TOKEN_MINUTES * 60_000);
    await tx.refreshToken.create({
      data: {
        schoolId: user.schoolId, userId: user.id, familyId, audience: o.audience, device: o.device ?? null,
        tokenHash: hashToken(refreshToken), expiresAt: refreshExpiresAt,
      },
    });
    const accessToken = await this.sign({ school: user.schoolId, family: familyId }, o.audience, user.id, accessExpiresAt);
    return {
      accessToken, accessExpiresAt: accessExpiresAt.toISOString(),
      refreshToken, refreshExpiresAt: refreshExpiresAt.toISOString(),
    };
  }

  /** Reads the account every time, so locking it or ending its logins works at once. */
  async check(accessToken: string): Promise<Omit<Principal, "scope"> | null> {
    const claims = await this.read(accessToken, [...SCHOOL_AUDIENCES]);
    if (!claims?.sub || typeof claims.school !== "string" || typeof claims.family !== "string") return null;
    const { sub: userId, school: schoolId, family: familyId } = claims;
    return this.db.inSchool(schoolId, async (tx) => {
      const live = await tx.refreshToken.findFirst({
        where: {
          schoolId, familyId, userId, revokedAt: null,
          user: { status: "ACTIVE" }, school: { status: { not: "CLOSED" } },
        },
        select: { audience: true, user: { select: { role: true } }, school: { select: { status: true } } },
      });
      if (!live || live.audience !== claims.aud) return null;
      return { userId, schoolId, familyId, role: live.user.role, audience: live.audience as Audience, paused: live.school.status === "PAUSED" };
    });
  }

  async refresh(refreshToken: string, ip: string): Promise<Tokens> {
    const schoolId = tokenSchool(refreshToken);
    if (!schoolId) throw notLoggedIn();
    // Errors are thrown after the transaction, so that ending a stolen login is saved.
    const tokens = await this.db.inSchool(schoolId, async (tx) => {
      const row = await tx.refreshToken.findFirst({
        where: { schoolId, tokenHash: hashToken(refreshToken), audience: { in: [...SCHOOL_AUDIENCES] } }, // a trusted device is not a login
        include: { user: { select: { status: true } }, school: { select: { status: true } } },
      });
      if (!row || row.revokedAt || row.expiresAt <= new Date()) return null;
      if (row.user.status !== "ACTIVE" || row.school.status === "CLOSED") return null;

      const first = await tx.refreshToken.updateMany({
        where: { schoolId, id: row.id, usedAt: null, revokedAt: null }, data: { usedAt: new Date() },
      });
      if (first.count === 0) {
        // Read again: another request may have used it a moment ago.
        const now = await tx.refreshToken.findFirst({ where: { schoolId, id: row.id } });
        if (!now?.usedAt || now.revokedAt || Date.now() - now.usedAt.getTime() > RETRY_MS) {
          await tx.refreshToken.updateMany({
            where: { schoolId, familyId: row.familyId, revokedAt: null }, data: { revokedAt: new Date() },
          });
          await writeSecurityEvent(tx, {
            schoolId, type: "REFRESH_TOKEN_REUSED", success: false, accountId: row.userId, ip,
          });
          return null;
        }
      }
      return this.create(tx, { id: row.userId, schoolId }, {
        audience: row.audience as Audience, device: row.device, familyId: row.familyId,
      });
    });
    if (!tokens) throw notLoggedIn();
    return tokens;
  }

  async end(tx: Tx, schoolId: string, which: { familyId: string } | { userId: string }): Promise<void> {
    await tx.refreshToken.updateMany({ where: { schoolId, ...which, revokedAt: null }, data: { revokedAt: new Date() } });
    if ("userId" in which) await tx.pushToken.deleteMany({ where: { schoolId, userId: which.userId } });
  }

  // A trusted device is a row next to the logins, so everything that ends all logins (log out everywhere, a new password,
  // an admin's lock) also ends the trust. It never opens anything without the password.
  async trust(tx: Tx, user: { id: string; schoolId: string }, device?: string) {
    const token = newToken(user.schoolId), expiresAt = new Date(Date.now() + TRUST_DAYS * 86_400_000);
    await tx.refreshToken.create({ data: { schoolId: user.schoolId, userId: user.id, familyId: randomUUID(), audience: TRUSTED, device: device ?? null, tokenHash: hashToken(token), expiresAt } });
    return { token, expiresAt: expiresAt.toISOString() };
  }
  private trustedRows = (user: { id: string; schoolId: string }) => ({ schoolId: user.schoolId, userId: user.id, audience: TRUSTED, revokedAt: null, expiresAt: { gt: new Date() } });
  async isTrusted(tx: Tx, user: { id: string; schoolId: string }, token: string): Promise<boolean> {
    return !!(await tx.refreshToken.findFirst({ where: { ...this.trustedRows(user), tokenHash: hashToken(token) }, select: { id: true } }));
  }
  trustedDevices(tx: Tx, user: { id: string; schoolId: string }) {
    return tx.refreshToken.findMany({ where: this.trustedRows(user), select: { device: true, createdAt: true, expiresAt: true }, orderBy: { createdAt: "desc" } });
  }
  async forgetDevices(tx: Tx, user: { id: string; schoolId: string }): Promise<void> {
    await tx.refreshToken.updateMany({ where: this.trustedRows(user), data: { revokedAt: new Date() } });
  }
  async endOthers(tx: Tx, user: { id: string; schoolId: string }, familyId: string): Promise<void> {
    await tx.refreshToken.updateMany({ where: { schoolId: user.schoolId, userId: user.id, familyId: { not: familyId }, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  /** The new phone's sealed secret travels with the person until the first correct code. `was`: valid only for the phone it replaces. */
  newPhone = (user: { id: string; schoolId: string }, sealed: string, was: string) =>
    this.sign({ school: user.schoolId, sealed, was: hashToken(was) }, NEW_PHONE, user.id, new Date(Date.now() + 10 * 60_000));
  async readNewPhone(token: string, user: { id: string; schoolId: string; totpSecretEnc: string | null }): Promise<string | null> {
    const c = await this.read(token, NEW_PHONE);
    return c?.sub === user.id && c.school === user.schoolId && user.totpSecretEnc && c.was === hashToken(user.totpSecretEnc) ? String(c.sealed) : null;
  }

  challenge(c: Challenge): Promise<string> {
    return this.sign({ school: c.schoolId, for: c.audience, stamp: c.stamp }, CHALLENGE, c.userId, new Date(Date.now() + 5 * 60_000));
  }

  async readChallenge(token: string): Promise<Challenge> {
    const claims = await this.read(token, CHALLENGE);
    if (!claims?.sub) throw notLoggedIn();
    return { userId: claims.sub, schoolId: String(claims.school), audience: claims.for as Audience, stamp: String(claims.stamp) };
  }
}
