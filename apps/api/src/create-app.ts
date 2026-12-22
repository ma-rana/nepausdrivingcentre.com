import { timingSafeEqual } from "node:crypto";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { NextFunction, Request, Response } from "express";
import { AppModule } from "./app.module";
import { hashToken } from "./auth/secrets";
import type { Env } from "./env";

export async function createApp(env: Env, options: { quiet?: boolean } = {}) {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.with(env), {
    rawBody: true, // Stripe signs the exact bytes
    logger: options.quiet ? false : ["log", "warn", "error"],
  });
  app.disable("x-powered-by");
  app.set("trust proxy", "loopback, uniquelocal"); // Nginx on this server, or Docker's own network

  // The portals call from the server, so without this all their visitors would share one address and one
  // limit. The address is believed only with the shared secret.
  const expected = Buffer.from(hashToken(env.WEB_TO_API_SECRET));
  app.use((req: Request, res: Response, next: NextFunction) => {
    const ip = req.headers["x-visitor-ip"];
    const secret = Buffer.from(hashToken(String(req.headers["x-web-secret"] ?? "")));
    if (typeof ip === "string" && timingSafeEqual(secret, expected)) Object.defineProperty(req, "ip", { value: ip });
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.enableShutdownHooks();
  return app;
}
