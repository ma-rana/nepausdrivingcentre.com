// The ONLY ways to reach the database.
//
// inSchool:  school work, as lms_app. schoolId comes from the verified login (or a saved job, or the
//            address being logged in to), never from a request value that nothing has proved. It is set
//            for one transaction only, so a pooled connection cannot leak it to the next request.
//            With no school set, row-level security returns nothing.
// platform:  schools, plans and security records, as lms_platform. It cannot read students or money.
//
// Never keep a transaction open while calling Stripe, email or storage. Save a job instead.
import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import type { Env } from "../env";
import { PrismaClient, type Prisma } from "../generated/prisma/client";

export const ENV = Symbol("ENV");
export type Tx = Prisma.TransactionClient;

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

@Injectable()
export class Database implements OnModuleDestroy {
  private readonly school: PrismaClient;
  readonly platform: PrismaClient;

  constructor(@Inject(ENV) env: Env) {
    // Always UTC, whatever the server's own setting is.
    const connect = (connectionString: string, max: number) =>
      new PrismaClient({ adapter: new PrismaPg({ connectionString, max, options: "-c timezone=UTC" }),
        // Bookings for one instructor wait for each other, so a busy moment needs some patience.
        transactionOptions: { maxWait: 10_000, timeout: 10_000 } });
    this.school = connect(env.DATABASE_URL, 10);
    this.platform = connect(env.PLATFORM_DATABASE_URL, 3);
  }

  inSchool<T>(schoolId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
    if (!UUID.test(schoolId)) throw new Error("inSchool needs a school id");
    return this.school.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.school_id', ${schoolId}, true)`;
      return work(tx);
    });
  }

  /** For tables that hold no school's data. Row-level security shows no school rows here. */
  get withoutSchool(): PrismaClient {
    return this.school;
  }

  async onModuleDestroy() {
    await Promise.all([this.school.$disconnect(), this.platform.$disconnect()]);
  }
}
