import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { RateLimit } from "./core/rate-limit";
import { loadEnv } from "./env";
import { Jobs, type EmailJob, type NotificationJob } from "./jobs/jobs";
import { Mailer } from "./jobs/mailer";
import { ExpiryWarnings } from "./people/expiry";

const app = await NestFactory.createApplicationContext(AppModule.with(loadEnv()), { logger: ["log", "warn", "error"] });
app.enableShutdownHooks();
const { boss } = app.get(Jobs);
const mailer = app.get(Mailer);
const limits = app.get(RateLimit);

await boss.work<EmailJob>("email", async (jobs) => {
  for (const job of jobs) await mailer.handle(job.data);
});
await boss.work<NotificationJob>("notification", async (jobs) => {
  for (const job of jobs) await mailer.notify(job.data);
});
await boss.schedule("expiry", "0 22 * * *"); // early morning in both cities
await boss.work("expiry", () => app.get(ExpiryWarnings).run());
await boss.schedule("cleanup", "15 * * * *");
await boss.work("cleanup", () => limits.removeOld());
new Logger("Worker").log("Worker is ready");
