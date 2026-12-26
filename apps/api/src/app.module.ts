import { Module, type DynamicModule } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { AccessGuard } from "./auth/access";
import { BookingsController } from "./booking/bookings.controller";
import { LessonMessages } from "./booking/messages";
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
import { Push } from "./jobs/push";
import { MessagesController } from "./people/messages.controller";
import { BranchesController } from "./people/branches.controller";
import { Deletion } from "./people/deletion";
import { ExpiryWarnings } from "./people/expiry";
import { InstructorsController } from "./people/instructors.controller";
import { StudentsController } from "./people/students.controller";
import { Holds } from "./booking/holds";
import { ChecklistController } from "./school/checklist.controller";
import { ContentController } from "./progress/content.controller";
import { ProgressController } from "./progress/progress.controller";
import { Sketches } from "./progress/sketches";
import { SettingsController } from "./school/settings.controller";
import { SchoolController } from "./school/school.controller";
import { Schools } from "./school/schools";
import { Sites } from "./site/sites";
import { AdminAuth } from "./admin/admin-auth";
import { AdminController } from "./admin/admin.controller";
import { Alerts } from "./admin/alerts";
import { OfficeController } from "./school/office.controller";
import { Reports } from "./school/reports";
import { ServiceController } from "./service/service.controller";
import { ServiceNews } from "./service/service-news";
import { Help } from "./service/help";
import { ServiceViews } from "./service/service-view";
import { TopsolvesController } from "./service/topsolves.controller";
import { Cards } from "./shop/cards";
import { PaymentsController } from "./shop/payments.controller";
import { ShopController } from "./shop/shop.controller";

// Every constructor uses @Inject(Name). The fast TypeScript runners do not produce the type
// information Nest would otherwise need, and an explicit name works everywhere.
@Module({})
export class AppModule {
  static with(env: Env): DynamicModule {
    return {
      module: AppModule,
      controllers: [AuthController, SchoolController, BranchesController, StudentsController, InstructorsController, BookingsController, ShopController, MessagesController, SettingsController, ChecklistController, ContentController, ProgressController, PaymentsController, OfficeController, AdminController, ServiceController, TopsolvesController],
      providers: [
        { provide: ENV, useValue: env },
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_FILTER, useClass: ErrorFilter },
        Database, RateLimit, Schools, Sessions, TwoStep, AuthService, Jobs, Mailer, Push, LessonMessages, ExpiryWarnings, Bookings, Holds, Deletion, Sketches, Cards, AdminAuth, Alerts, Reports, Sites, Help, ServiceViews, ServiceNews,
      ],
    };
  }
}
