import { createHash } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { Database } from "./database";
import { AppError } from "./errors";

const MINUTE = 60_000;
export const LIMITS = {
  loginAccountAddress: { max: 5, ms: 15 * MINUTE }, // one account from one address
  loginAccount: { max: 30, ms: 60 * MINUTE }, // one account from anywhere
  loginAddress: { max: 50, ms: 15 * MINUTE }, // one address, any account
  twoStep: { max: 5, ms: 15 * MINUTE },
  email: { max: 3, ms: 60 * MINUTE }, // reset and verification messages for one person
  emailAddress: { max: 20, ms: 60 * MINUTE },
  bookings: { max: 30, ms: 60 * MINUTE }, // books, moves and asks by one student
  checkout: { max: 20, ms: 60 * MINUTE },
  announce: { max: 5, ms: 24 * 60 * MINUTE },
  register: { max: 10, ms: 60 * MINUTE },
} as const;

@Injectable()
export class RateLimit {
  constructor(@Inject(Database) private readonly db: Database) {}

  private key(name: string, parts: string[]) {
    return createHash("sha256").update(JSON.stringify([name, ...parts])).digest("base64url");
  }

  /** Counts this attempt first, so attempts at the same moment cannot slip through together. */
  async hit(name: keyof typeof LIMITS, ...parts: string[]): Promise<void> {
    const { max, ms } = LIMITS[name];
    const key = this.key(name, parts);
    // PostgreSQL does all the clock work: a Date in raw SQL would lose its time zone.
    const [row] = await this.db.withoutSchool.$queryRaw<{ count: number; seconds: number }[]>`
      INSERT INTO rate_limits (key, count, reset_at) VALUES (${key}, 1, now() + ${ms} * interval '1 millisecond')
      ON CONFLICT (key) DO UPDATE SET
        count = CASE WHEN rate_limits.reset_at <= now() THEN 1 ELSE rate_limits.count + 1 END,
        reset_at = CASE WHEN rate_limits.reset_at <= now() THEN EXCLUDED.reset_at ELSE rate_limits.reset_at END
      RETURNING count, ceil(extract(epoch FROM reset_at - now()))::int AS seconds`;
    if (row && row.count > max) {
      throw new AppError(429, "TOO_MANY_ATTEMPTS", "Too many attempts. Please wait and try again.", { seconds: row.seconds });
    }
  }

  async clear(name: keyof typeof LIMITS, ...parts: string[]): Promise<void> {
    await this.db.withoutSchool.rateLimit.deleteMany({ where: { key: this.key(name, parts) } });
  }

  async removeOld(): Promise<void> {
    await this.db.withoutSchool.rateLimit.deleteMany({ where: { resetAt: { lt: new Date() } } });
  }
}
