import { Catch, HttpException, Logger, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import type { Response } from "express";
import type { z } from "zod";

/** Every expected refusal. Apps act on `code`; `message` is safe to show. */
export class AppError extends HttpException {
  constructor(status: number, readonly code: string, message: string, readonly details?: unknown) {
    super(message, status);
  }
}

export const notFound = () => new AppError(404, "NOT_FOUND", "Not found");
export const notLoggedIn = () => new AppError(401, "NOT_LOGGED_IN", "Please log in again");
export const notAllowed = () => new AppError(403, "NOT_ALLOWED", "You cannot do this");

/** Checks input. The message names the field and never repeats the value. */
export function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const fields = result.error.issues.map((i) => ({ field: i.path.join("."), message: i.message }));
  throw new AppError(400, "INVALID_INPUT", fields[0]?.message ?? "Check the form", fields);
}

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly log = new Logger("Error");

  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (error instanceof AppError) {
      return res.status(error.getStatus()).json({ code: error.code, message: error.message, details: error.details });
    }
    if (error instanceof HttpException) {
      return res.status(error.getStatus()).json({ code: "REQUEST_REFUSED", message: "Request refused" });
    }
    // Name and stack only: database errors can carry personal details in their message.
    const e = error instanceof Error ? error : new Error("unknown");
    this.log.error(`${e.name}\n${(e.stack ?? "").split("\n").filter((l) => /^\s+at /.test(l)).slice(0, 8).join("\n")}`);
    return res.status(500).json({ code: "SERVER_ERROR", message: "Something went wrong. Please try again." });
  }
}
