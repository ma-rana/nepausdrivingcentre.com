// The owner's side of the service portal: look, and ask. Only Topsolves changes the service.
import { randomUUID } from "node:crypto";
import { Body, Controller, Get, HttpCode, Inject, Post } from "@nestjs/common";
import { HelpStart, Ok, ServiceRequestInput, ServiceView } from "@lms/shared";
import { Allow, EvenPaused, Who, type Principal } from "../auth/access";
import { Database } from "../core/database";
import { AppError, parse } from "../core/errors";
import { writeAudit } from "../core/records";
import { actor } from "../people/common";
import { Help } from "./help";
import { ServiceViews } from "./service-view";

const MOST_OPEN = 10;

@Controller("service")
export class ServiceController {
  constructor(@Inject(Database) private readonly db: Database, @Inject(ServiceViews) private readonly views: ServiceViews, @Inject(Help) private readonly help: Help) {}

  @Allow("settings.change") @Get()
  async view(@Who() { schoolId }: Principal) {
    return ServiceView.parse(await this.views.view(schoolId, { drafts: false }));
  }

  @Allow("settings.change") @EvenPaused() @Post("requests") @HttpCode(200)
  async ask(@Who() who: Principal, @Body() body: unknown) {
    const { feature, message } = parse(ServiceRequestInput, body), { schoolId } = who;
    const open = (await this.views.requests(schoolId)).filter((r) => r.state === "OPEN");
    if (feature && open.some((r) => r.feature === feature)) throw new AppError(409, "ALREADY_ASKED", "You have already asked for this. Topsolves will answer soon.");
    if (open.length >= MOST_OPEN) throw new AppError(409, "TOO_MANY_REQUESTS_OPEN", "There are already 10 open requests. Please wait for an answer.");
    await this.db.inSchool(schoolId, (tx) => writeAudit(tx, { schoolId, actor: actor(who), action: "request.sent", recordType: "feature_request", recordId: randomUUID(), after: { feature }, reason: message }));
    return Ok.parse({ ok: true });
  }

  @Allow("settings.change") @EvenPaused() @Post("help") @HttpCode(200)
  async allowHelp(@Who() who: Principal, @Body() body: unknown) {
    await this.help.start(who.schoolId, { type: "USER", id: who.userId }, parse(HelpStart, body).reason);
    return Ok.parse({ ok: true });
  }
  @Allow("settings.change") @EvenPaused() @Post("help/end") @HttpCode(200)
  async endHelp(@Who() who: Principal) {
    await this.help.end(who.schoolId, { type: "USER", id: who.userId });
    return Ok.parse({ ok: true });
  }
}
