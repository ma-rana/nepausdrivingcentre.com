// Passwords, random tokens and encryption. Nothing here is ever logged.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";

// OWASP's Argon2id minimum. The library's default algorithm is Argon2id.
const ARGON = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

export const hashPassword = (password: string) => hash(password, ARGON);

const nobody = hashPassword(randomBytes(16).toString("hex"));

/** Takes the same time when the account does not exist, so the answer gives nothing away. */
export async function checkPassword(stored: string | undefined, password: string): Promise<boolean> {
  const matches = await verify(stored ?? (await nobody), password).catch(() => false);
  return matches && stored !== undefined;
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("base64url");

/** "<school id>.<random>". The school part only says where to look; the random part is the proof. */
export const newToken = (schoolId: string) => `${schoolId}.${randomBytes(32).toString("base64url")}`;

export function tokenSchool(token: string): string | null {
  const match = /^([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\.[\w-]{43}$/.exec(token);
  return match?.[1] ?? null;
}

const aesKey = (key: string) => createHash("sha256").update(key).digest();

/** `owner` ties the sealed text to one account, so it cannot be copied to another. */
export function seal(text: string, key: string, owner: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", aesKey(key), iv).setAAD(Buffer.from(owner));
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

export function open(sealed: string, key: string, owner: string): string {
  const data = Buffer.from(sealed, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", aesKey(key), data.subarray(0, 12)).setAAD(Buffer.from(owner));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
}

/** Asks a public list of leaked passwords. Only the first 5 characters of a hash leave the server. */
export async function isLeaked(password: string): Promise<boolean> {
  const sha = createHash("sha1").update(password).digest("hex").toUpperCase();
  try {
    const res = await fetch(`https://api.pwnedpasswords.com/range/${sha.slice(0, 5)}`, {
      headers: { "Add-Padding": "true" }, signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return false;
    return (await res.text()).split("\n").some((l) => l.startsWith(sha.slice(5)) && !l.trim().endsWith(":0"));
  } catch {
    return false; // the list being offline must not stop people from registering
  }
}
