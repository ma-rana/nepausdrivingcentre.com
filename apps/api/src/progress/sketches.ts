// Photos of paper sketches: private files outside the web folders, read only through the API's own check.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Inject, Injectable } from "@nestjs/common";
import { SKETCH_MAX_BYTES } from "@lms/shared";
import { ENV } from "../core/database";
import { AppError } from "../core/errors";
import type { Env } from "../env";

const bad = () => new AppError(400, "NOT_A_PHOTO", "Please choose a JPEG photo");

const tooBig = () => new AppError(413, "PHOTO_TOO_BIG", "This photo is too big");

/** Copies a JPEG without its hidden details: a phone writes the place and time into them. */
export function cleanJpeg(b: Buffer): Buffer {
  if (b.length < 4 || b.readUInt16BE(0) !== 0xffd8) throw bad();
  const keep = [b.subarray(0, 2)];
  for (let at = 2; at + 4 <= b.length;) {
    if (b[at] !== 0xff) throw bad();
    const marker = b[at + 1]!;
    if (marker === 0xff) { at++; continue; } // padding
    if (marker === 0xda) return Buffer.concat([...keep, b.subarray(at)]); // from here on it is the picture itself
    const end = at + 2 + b.readUInt16BE(at + 2);
    if (end < at + 4 || end > b.length) throw bad();
    const hidden = (marker >= 0xe1 && marker <= 0xef && marker !== 0xe2 && marker !== 0xee) || marker === 0xfe; // keeps the colour information
    if (!hidden) keep.push(b.subarray(at, end));
    at = end;
  }
  throw bad();
}

@Injectable()
export class Sketches {
  constructor(@Inject(ENV) private readonly env: Env) {}

  async receive(stream: AsyncIterable<Buffer>): Promise<Buffer> {
    const parts: Buffer[] = [];
    let size = 0;
    for await (const part of stream) {
      size += part.length;
      // Stopping at once would cut the connection, and the phone would never see why. The rest is thrown away unread.
      if (size > SKETCH_MAX_BYTES * 4) throw tooBig();
      if (size <= SKETCH_MAX_BYTES) parts.push(part);
    }
    if (size > SKETCH_MAX_BYTES) throw tooBig();
    return cleanJpeg(Buffer.concat(parts));
  }
  private path(schoolId: string, key: string): string {
    if (!/^[0-9a-f-]{36}\.jpg$/.test(key)) throw new Error("Not a sketch");
    return join(this.env.FILES_DIR, schoolId, key);
  }
  async save(schoolId: string, jpeg: Buffer): Promise<string> {
    const key = `${randomUUID()}.jpg`, path = this.path(schoolId, key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, jpeg, { flag: "wx", mode: 0o600 });
    return key;
  }
  read = (schoolId: string, key: string) => readFile(this.path(schoolId, key));
  remove = (schoolId: string, key: string) => rm(this.path(schoolId, key), { force: true });
}
