import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { RateLimit } from "./core/rate-limit";
import { loadEnv } from "./env";
import { Holds } from "./booking/holds";
import { LessonMessages } from "./booking/messages";
import { Jobs, type EmailJob, type NotificationJob, type ReceiptJob, type RefundJob, type ReminderJob } from "./jobs/jobs";
import { Mailer } from "./jobs/mailer";
import { Push } from "./jobs/push";
import { Sites } from "./site/sites";
import { Alerts } from "./admin/alerts";
import { ServiceNews } from "./service/service-news";
import { Cards } from "./shop/cards";
import { ExpiryWarnings } from "./people/expiry";

const app = await NestFactory.createApplicationContext(AppModule.with(loadEnv()), { logger: ["log", "warn", "error"] });
app.enableShutdownHooks();
const { boss } = app.get(Jobs);
const mailer = app.get(Mailer);
const push = app.get(Push);
const lessons = app.get(LessonMessages);
const limits = app.get(RateLimit);

// Several at once, each as its own job: one that fails does not send the others again.
const several = { localConcurrency: 4 };
await boss.work<EmailJob>("email", several, async (jobs) => {
  for (const job of jobs) await mailer.handle(job.data);
});
await boss.work<NotificationJob>("notification", several, async (jobs) => {
  for (const job of jobs) await mailer.notify(job.data);
});
await boss.work<NotificationJob>("push", several, async (jobs) => {
  for (const job of jobs) await push.send(job.data);
});
await boss.work<ReceiptJob>("receipts", async (jobs) => {
  for (const job of jobs) await push.receipts(job.data);
});
await boss.work<ReminderJob>("reminder", several, async (jobs) => {
  for (const job of jobs) await lessons.remind(job.data);
});
await boss.work<RefundJob, void, { includeMetadata: true }>("refund", { includeMetadata: true }, async (jobs) => {
  for (const job of jobs) await app.get(Cards).sendRefund(job.data, job.retryCount >= job.retryLimit);
});
await boss.schedule("compare", "30 20 * * *"); // before the office opens
await boss.work("compare", () => app.get(Cards).compare());
await boss.schedule("sites", "*/5 * * * *");
await boss.work("sites", () => app.get(Sites).run());
await boss.schedule("alerts", "*/10 * * * *");
await boss.work("alerts", async () => {
  await app.get(Alerts).run();
  await app.get(ServiceNews).run();
});
await boss.schedule("expiry", "0 22 * * *"); // early morning in both cities
await boss.work("expiry", () => app.get(ExpiryWarnings).run());
await boss.schedule("holds", "* * * * *");
await boss.work("holds", () => app.get(Holds).run());
await boss.schedule("cleanup", "15 * * * *");
await boss.work("cleanup", () => limits.removeOld());
new Logger("Worker").log("Worker is ready");
