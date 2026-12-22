import { Module, type DynamicModule } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { AccessGuard } from "./auth/access";
import { BookingsController } from "./booking/bookings.controller";
import { Bookings } from "./booking/bookings.service";
import { AuthController } from "./auth/auth.controller";
import { AuthService } from "./auth/auth.service";
import { Sessions } from "./auth/sessions";
import { TwoStep } from "./auth/two-step";
import { Database, ENV } from "./core/database";
import { ErrorFilter } from "./core/errors";
import { RateLimit } from "./core/rate-limit";
import type { Env } from "./env";
import { Jobs } from "./jobs/jobs";
import { Mailer } from "./jobs/mailer";
import { BranchesController } from "./people/branches.controller";
import { ExpiryWarnings } from "./people/expiry";
import { InstructorsController } from "./people/instructors.controller";
import { StudentsController } from "./people/students.controller";
import { SchoolController } from "./school/school.controller";
import { Schools } from "./school/schools";
import { ShopController } from "./shop/shop.controller";

// Every constructor uses @Inject(Name). The fast TypeScript runners do not produce the type
// information Nest would otherwise need, and an explicit name works everywhere.
@Module({})
export class AppModule {
  static with(env: Env): DynamicModule {
    return {
      module: AppModule,
      controllers: [AuthController, SchoolController, BranchesController, StudentsController, InstructorsController, BookingsController, ShopController],
      providers: [
        { provide: ENV, useValue: env },
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_FILTER, useClass: ErrorFilter },
        Database, RateLimit, Schools, Sessions, TwoStep, AuthService, Jobs, Mailer, ExpiryWarnings, Bookings,
      ],
    };
  }
}
