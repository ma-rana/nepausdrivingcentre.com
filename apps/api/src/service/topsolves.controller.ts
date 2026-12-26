// The Topsolves side of the service portal. The school comes from the login token. Ids are in the body, never in the address.
import { Body, Controller, Get, HttpCode, Inject, Ip, Post, Put } from "@nestjs/common";
import {
  AdminLoginRequest, AdminLoginResponse, AdminToken, assertTransition, ChallengeRequest, ChecklistView, FEATURES, FeatureSwitch, HelpAct, HelpFind, HelpPerson, HelpStart, IllegalTransitionError, InvoiceDraft, InvoiceStep, LimitChange, Ok, PlanChange, RequestAnswer,
  SCHOOL_TRANSITIONS, StatusChange, TeamChecklistAdd, TeamChecklistChange, TeamView, TOP_SOLVES_CHECKLIST, TwoStepRequest, TwoStepSetupResponse, type ChecklistSide, type Transitions,
} from "@lms/shared";
import { AdminAuth, type AdminPrincipal } from "../admin/admin-auth";
import { Public, TopsolvesOnly, WhichAdmin } from "../auth/access";
import { Database, type Tx } from "../core/database";
import { AppError, notFound, parse } from "../core/errors";
import { writeAudit, type AuditEntry } from "../core/records";
import { isOff } from "../school/features";
import { Help } from "./help";
import { endOf, ServiceViews } from "./service-view";

const changed = () => new AppError(409, "ALREADY_CHANGED", "This was changed in the meantime. Please look again.");
const ok = { ok: true } as const;
function step<S extends string>(table: Transitions<S>, from: S, to: S) {
  try {
    assertTransition(table, from, to);
  } catch (e) {
    throw e instanceof IllegalTransitionError ? changed() : e;
  }
}

@Controller("topsolves")
export class TopsolvesController {
  constructor(@Inject(AdminAuth) private readonly auth: AdminAuth, @Inject(Database) private readonly db: Database, @Inject(ServiceViews) private readonly views: ServiceViews, @Inject(Help) private readonly help: Help) {}

  @Public() @Post("login") @HttpCode(200)
  async topsolvesLogin(@Body() body: unknown, @Ip() ip: string) {
    return AdminLoginResponse.parse(await this.auth.login(parse(AdminLoginRequest, body), ip, "TOPSOLVES_PORTAL"));
  }
  @Public() @Post("two-step/setup") @HttpCode(200)
  async topsolvesSetUp(@Body() body: unknown) {
    return TwoStepSetupResponse.parse(await this.auth.setUp(parse(ChallengeRequest, body).challenge));
  }
  @Public() @Post("two-step") @HttpCode(200)
  async topsolvesTwoStep(@Body() body: unknown, @Ip() ip: string) {
    const { challenge, code } = parse(TwoStepRequest, body);
    return AdminToken.parse(await this.auth.twoStep(challenge, code, ip));
  }
  @TopsolvesOnly() @Post("logout") @HttpCode(200)
  async logout(@WhichAdmin() who: AdminPrincipal) {
    await this.auth.logout(who);
    return Ok.parse(ok);
  }

  @TopsolvesOnly() @Get("service")
  async view(@WhichAdmin() { adminId, schoolId }: AdminPrincipal) {
    const { platform } = this.db;
    const [view, server, plans, { email }] = await Promise.all([
      this.views.view(schoolId, { drafts: true }), this.views.server(), platform.plan.findMany({ orderBy: { monthlyCents: "asc" } }), platform.platformAdmin.findUniqueOrThrow({ where: { id: adminId }, select: { email: true } }),
    ]);
    return TeamView.parse({ ...view, ...server, plans, email });
  }

  @TopsolvesOnly() @Put("features")
  async feature(@WhichAdmin() who: AdminPrincipal, @Body() body: unknown) {
    const { name, on, endsOn } = parse(FeatureSwitch, body), { schoolId } = who, endsAt = this.future(endsOn);
    await this.change(who, async (tx) => {
      const was = await tx.schoolFeature.findFirst({ where: { schoolId, name } });
      await tx.schoolFeature.upsert({ where: { schoolId_name: { schoolId, name } }, create: { schoolId, name, enabled: on, endsAt }, update: { enabled: on, endsAt } });
      return { action: "feature.switched", recordType: "school", recordId: schoolId, before: { on: !isOff(was ?? undefined) }, after: { feature: name, title: FEATURES[name].title, on, endsOn } };
    });
    return Ok.parse(ok);
  }
  @TopsolvesOnly() @Put("plan")
  async plan(@WhichAdmin() who: AdminPrincipal, @Body() body: unknown) {
    const { code, endsOn } = parse(PlanChange, body), { schoolId } = who, planEndsAt = this.future(endsOn);
    await this.change(who, async (tx) => {
      const plan = await tx.plan.findUnique({ where: { code } });
      if (!plan) throw new AppError(400, "PLAN_NOT_FOUND", "Choose a plan");
      const was = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { plan: { select: { code: true } } } });
      await tx.school.update({ where: { id: schoolId }, data: { planId: plan.id, planEndsAt }, select: { id: true } });
      return { action: "plan.changed", recordType: "school", recordId: schoolId, before: { plan: was.plan.code }, after: { plan: code, endsOn } };
    });
    return Ok.parse(ok);
  }
  /** Nobody already there is ever removed by a lower number. */
  @TopsolvesOnly() @Put("limits")
  async limit(@WhichAdmin() who: AdminPrincipal, @Body() body: unknown) {
    const { name, value, endsOn } = parse(LimitChange, body), { schoolId } = who, endsAt = this.future(endsOn), where = { schoolId_name: { schoolId, name } };
    await this.change(who, async (tx) => {
      const was = await tx.schoolLimit.findUnique({ where });
      if (value !== null) await tx.schoolLimit.upsert({ where, create: { schoolId, name, value, endsAt }, update: { value, endsAt } });
      else if (was) await tx.schoolLimit.update({ where, data: { endsAt: new Date() } }); // the plan's own number counts again
      return { action: "limit.changed", recordType: "school", recordId: schoolId, before: { value: was?.value ?? null }, after: { limit: name, value, endsOn } };
    });
    return Ok.parse(ok);
  }
  @TopsolvesOnly() @Put("status")
  async status(@WhichAdmin() who: AdminPrincipal, @Body() body: unknown) {
    const { status, reason } = parse(StatusChange, body), { schoolId } = who;
    await this.change(who, async (tx) => {
      const was = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { status: true } });
      step(SCHOOL_TRANSITIONS, was.status, status);
      const { count } = await tx.school.updateMany({ where: { id: schoolId, status: was.status }, data: { status } });
      if (count !== 1) throw changed();
      return { action: "school.status", recordType: "school", recordId: schoolId, before: { status: was.status }, after: { status }, reason };
    });
    return Ok.parse(ok);
  }

  @TopsolvesOnly() @Post("requests/answer") @HttpCode(200)
  async answer(@WhichAdmin() who: AdminPrincipal, @Body() body: unknown) {
    const { id, state, answer } = parse(RequestAnswer, body), { schoolId } = who;
    await this.change(who, async (tx) => {
      await this.lock(tx, `request:${id}`);
      const rows = await tx.auditLog.findMany({ where: { schoolId, recordType: "feature_request", recordId: id } });
      if (!rows.length) throw notFound();
      if (rows.some((r) => r.action === "request.answered")) throw changed();
      return { action: "request.answered", recordType: "feature_request", recordId: id, after: { state }, reason: answer };
    });
    return Ok.parse(ok);
  }

  // --- Invoices of Topsolves. A draft can be made again; a sent one never changes. ---

  @TopsolvesOnly() @Post("invoices") @HttpCode(200)
  async invoice(@WhichAdmin() who: AdminPrincipal, @Body() body: unknown) {
    const { month: text, discountCents, discountReason } = parse(InvoiceDraft, body), { schoolId } = who, month = new Date(`${text}-01`), where = { schoolId_month: { schoolId, month } };
    await this.change(who, async (tx) => {
      await this.lock(tx, "platform_invoices");
      const was = await tx.platformInvoice.findUnique({ where });
      if (was?.sentAt) throw new AppError(409, "ALREADY_SENT", "The invoice for this month was already sent");
      const { plan, schoolFeatures } = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { plan: true, schoolFeatures: true } });
      if (discountCents > plan.monthlyCents) throw new AppError(400, "DISCOUNT_TOO_BIG", "The discount is more than the plan costs");
      const on = Object.entries(FEATURES).filter(([name]) => !isOff(schoolFeatures.find((f) => f.name === name)));
      const lines = [{ name: `${plan.name} plan`, cents: plan.monthlyCents }, ...on.map(([, f]) => ({ name: f.title, cents: 0 })), ...(discountCents ? [{ name: `Discount: ${discountReason}`, cents: -discountCents }] : [])];
      const data = { lines, amountCents: plan.monthlyCents - discountCents }, last = await tx.platformInvoice.aggregate({ _max: { number: true } });
      const saved = await tx.platformInvoice.upsert({ where, create: { ...data, schoolId, month, number: (last._max.number ?? 0) + 1 }, update: data });
      return { action: "invoice.drafted", recordType: "platform_invoice", recordId: saved.id, after: { month: text, amountCents: data.amountCents } };
    });
    return Ok.parse(ok);
  }
  @TopsolvesOnly() @Post("invoices/step") @HttpCode(200)
  async invoiceStep(@WhichAdmin() who: AdminPrincipal, @Body() body: unknown) {
    const { id, step: next } = parse(InvoiceStep, body), { schoolId } = who, now = new Date();
    await this.change(who, async (tx) => {
      const invoice = await tx.platformInvoice.findFirst({ where: { schoolId, id } });
      if (!invoice) throw notFound();
      // Nothing to pay is paid at once.
      const { count } = next === "SEND" ? await tx.platformInvoice.updateMany({ where: { schoolId, id, sentAt: null }, data: { sentAt: now, ...(invoice.amountCents ? {} : { paidAt: now }) } })
        : await tx.platformInvoice.updateMany({ where: { schoolId, id, sentAt: { not: null }, paidAt: null }, data: { paidAt: now } });
      if (count !== 1) throw changed();
      return { action: next === "SEND" ? "invoice.sent" : "invoice.paid", recordType: "platform_invoice", recordId: id, after: { month: invoice.month.toISOString().slice(0, 7), amountCents: invoice.amountCents } };
    });
    return Ok.parse(ok);
  }

  // --- Emergency help: see help.ts ---

  @TopsolvesOnly() @Post("help") @HttpCode(200)
  async startHelp(@WhichAdmin() { adminId, schoolId }: AdminPrincipal, @Body() body: unknown) {
    await this.help.start(schoolId, { type: "PLATFORM_ADMIN", id: adminId }, parse(HelpStart, body).reason);
    return Ok.parse(ok);
  }
  @TopsolvesOnly() @Post("help/end") @HttpCode(200)
  async endHelp(@WhichAdmin() { adminId, schoolId }: AdminPrincipal) {
    await this.help.end(schoolId, { type: "PLATFORM_ADMIN", id: adminId });
    return Ok.parse(ok);
  }
  @TopsolvesOnly() @Post("help/find") @HttpCode(200)
  async findPerson(@WhichAdmin() { adminId, schoolId }: AdminPrincipal, @Body() body: unknown) {
    return HelpPerson.parse(await this.help.find(schoolId, adminId, parse(HelpFind, body).email));
  }
  @TopsolvesOnly() @Post("help/act") @HttpCode(200)
  async act(@WhichAdmin() { adminId, schoolId }: AdminPrincipal, @Body() body: unknown) {
    await this.help.act(schoolId, adminId, parse(HelpAct, body));
    return Ok.parse(ok);
  }

  // --- The project list ---

  @TopsolvesOnly() @Get("checklist")
  async checklist(@WhichAdmin() { schoolId }: AdminPrincipal) {
    const items = await this.db.platform.checklistItem.findMany({ where: { schoolId }, orderBy: [{ side: "desc" }, { position: "asc" }] });
    return ChecklistView.parse({ items: items.map((i) => ({ ...i, plannedFor: i.plannedFor?.toISOString().slice(0, 10) ?? null, approvedOn: i.approvedAt?.toISOString().slice(0, 10) ?? null })) });
  }
  @TopsolvesOnly() @Post("checklist") @HttpCode(200)
  async addItem(@WhichAdmin() who: AdminPrincipal, @Body() body: unknown) {
    const { side, title } = parse(TeamChecklistAdd, body), { schoolId } = who;
    await this.change(who, async (tx) => {
      const item = await tx.checklistItem.create({ data: { schoolId, side, title, position: await tx.checklistItem.count({ where: { schoolId, side } }) } });
      return { action: "checklist.added", recordType: "checklist", recordId: item.id, after: { title } };
    });
    return Ok.parse(ok);
  }
  /** Only the owner can finish something that Topsolves built. */
  @TopsolvesOnly() @Put("checklist")
  async changeItem(@WhichAdmin() who: AdminPrincipal, @Body() body: unknown) {
    const { id, status, plannedFor } = parse(TeamChecklistChange, body), { schoolId } = who;
    await this.change(who, async (tx) => {
      const item = await tx.checklistItem.findFirst({ where: { schoolId, id } });
      if (!item) throw notFound();
      const next = status ?? item.status;
      if (next !== item.status) step(TOP_SOLVES_CHECKLIST[item.side as ChecklistSide], item.status, next);
      const { count } = await tx.checklistItem.updateMany({ where: { schoolId, id, status: item.status }, data: { status: next, plannedFor: plannedFor ? new Date(plannedFor) : null, ...(next === "DONE" && next !== item.status ? { approvedAt: new Date() } : {}) } });
      if (count !== 1) throw changed();
      return { action: "checklist.changed", recordType: "checklist", recordId: id, before: { status: item.status }, after: { status: next, plannedFor } };
    });
    return Ok.parse(ok);
  }

  /** Every change and its audit row are saved together. */
  private change = ({ adminId, schoolId }: AdminPrincipal, work: (tx: Tx) => Promise<Omit<AuditEntry, "schoolId" | "actor">>) =>
    this.db.platform.$transaction(async (tx) => writeAudit(tx, { ...(await work(tx)), schoolId, actor: { type: "PLATFORM_ADMIN", id: adminId } }));
  private lock = (tx: Tx, key: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  private future(day: string | null): Date | null {
    const end = endOf(day);
    if (end && end <= new Date()) throw new AppError(400, "DATE_PAST", "The last day must be today or later");
    return end;
  }
}
