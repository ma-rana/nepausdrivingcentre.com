import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { RateLimit } from "./core/rate-limit";
import { loadEnv } from "./env";
import { Jobs, type EmailJob } from "./jobs/jobs";
import { Mailer } from "./jobs/mailer";

const app = await NestFactory.createApplicationContext(AppModule.with(loadEnv()), { logger: ["log", "warn", "error"] });
app.enableShutdownHooks();
const { boss } = app.get(Jobs);
const mailer = app.get(Mailer);
const limits = app.get(RateLimit);

await boss.work<EmailJob>("email", async (jobs) => {
  for (const job of jobs) await mailer.handle(job.data);
});
await boss.schedule("cleanup", "15 * * * *");
await boss.work("cleanup", () => limits.removeOld());
new Logger("Worker").log("Worker is ready");
