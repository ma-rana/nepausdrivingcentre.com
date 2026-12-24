import { randomInt } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { Secret, TOTP } from "otpauth";
import { ENV, type Tx } from "../core/database";
import type { Env } from "../env";
import type { User } from "../generated/prisma/client";
import { hashToken, open, seal } from "./secrets";

const PERIOD = 30;
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i
const part = () => Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join("");

@Injectable()
export class TwoStep {
  constructor(@Inject(ENV) private readonly env: Env) {}

  private totp(user: User, secret: string, issuer = "Driving school") {
    return new TOTP({ issuer, label: user.email, period: PERIOD, secret: Secret.fromBase32(secret) });
  }

  /** A new secret. It counts only after the first correct code. */
  async begin(tx: Tx, user: User, schoolName: string) {
    const secret = new Secret({ size: 20 }).base32;
    await tx.user.updateMany({
      where: { schoolId: user.schoolId, id: user.id, totpConfirmedAt: null },
      data: { totpSecretEnc: seal(secret, this.env.TOTP_ENCRYPTION_KEY, user.id) },
    });
    return this.show(user, secret, schoolName);
  }
  private show = (user: User, secret: string, schoolName: string) => ({ secret, uri: this.totp(user, secret, schoolName).toString(), account: user.email });

  /** For a new phone: the old one keeps working until the new one has shown a correct code. */
  offer(user: User, schoolName: string) {
    const secret = new Secret({ size: 20 }).base32;
    return { ...this.show(user, secret, schoolName), sealed: seal(secret, this.env.TOTP_ENCRYPTION_KEY, user.id) };
  }

  /** A 6-digit code or one of the backup codes. */
  prove = (tx: Tx, user: User, code: string) => (code.length > 6 ? this.useBackupCode(tx, user, code) : this.check(tx, user, code));

  /** True once for each code: the same code cannot be used again. */
  async check(tx: Tx, user: User, code: string): Promise<boolean> {
    if (!user.totpSecretEnc) return false;
    const delta = this.totp(user, open(user.totpSecretEnc, this.env.TOTP_ENCRYPTION_KEY, user.id))
      .validate({ token: code, window: 1 });
    if (delta === null) return false;
    const step = Math.floor(Date.now() / 1000 / PERIOD) + delta;
    const saved = await tx.user.updateMany({
      where: { schoolId: user.schoolId, id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
      data: { totpLastStep: step },
    });
    return saved.count === 1;
  }

  async useBackupCode(tx: Tx, user: User, code: string): Promise<boolean> {
    const used = await tx.backupCode.updateMany({
      where: { schoolId: user.schoolId, userId: user.id, codeHash: hashToken(code.toLowerCase()), usedAt: null },
      data: { usedAt: new Date() },
    });
    return used.count === 1;
  }

  async newBackupCodes(tx: Tx, user: User): Promise<string[]> {
    const codes = Array.from({ length: 10 }, () => `${part()}-${part()}`);
    await tx.backupCode.deleteMany({ where: { schoolId: user.schoolId, userId: user.id } });
    await tx.backupCode.createMany({
      data: codes.map((c) => ({ schoolId: user.schoolId, userId: user.id, codeHash: hashToken(c) })),
    });
    return codes;
  }
}
