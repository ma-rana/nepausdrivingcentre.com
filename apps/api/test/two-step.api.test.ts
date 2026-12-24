import { beforeEach, describe, expect, it } from "vitest";
import { codeFor, PASSWORD } from "./harness";
import { a, api, as, b, inA, useLessons } from "./lessons";

useLessons();
let secret: string, backup: string[], token: string, refreshToken: string;
const post = (path: string, body: unknown, t?: string) => api.call("POST", `/auth/${path}`, { body, token: t });
const first = async (extra = {}, school = "a") => (await api.call("POST", "/auth/login", { body: { school: { host: `portal.${(await api.db.platform.school.findUniqueOrThrow({ where: { id: (school === "a" ? a : b).schoolId }, select: { ownDomain: true } })).ownDomain}` }, audience: "OWNER_PORTAL", email: `owner@${school}.example`, password: PASSWORD, ...extra } })).body;
/** A code works once, so each step in a test may use the next one. */
const again = () => inA((tx) => tx.user.updateMany({ where: { schoolId: a.schoolId, id: a.owner }, data: { totpLastStep: null } }));
const events = async (type: string) => inA((tx) => tx.securityEvent.count({ where: { schoolId: a.schoolId, type } }));
beforeEach(async () => {
  await inA(async (tx) => { await tx.user.updateMany({ where: { schoolId: a.schoolId, id: a.owner }, data: { totpSecretEnc: null, totpConfirmedAt: null, totpLastStep: null } }); await tx.backupCode.deleteMany({ where: { schoolId: a.schoolId } }); });
  const { challenge } = await first(), setup = (await post("two-step/setup", { challenge })).body;
  secret = setup.secret;
  expect(setup.account).toBe("owner@a.example");
  const done = (await post("two-step/confirm", { challenge, code: codeFor(secret) })).body;
  backup = done.backupCodes; token = done.tokens.accessToken; refreshToken = done.tokens.refreshToken;
  await again();
});
const trust = async () => { const { challenge } = await first(); const r = (await post("two-step", { challenge, code: codeFor(secret), trust: true, device: "Chrome on Windows" })).body; await again(); return r; };
const status = async (t = token) => (await api.call("GET", "/auth/my-two-step", { token: t })).body;

describe("a trusted computer", () => {
  it("needs no code for 30 days, but always the password", async () => {
    const { trustedDevice } = await trust();
    expect(Date.parse(trustedDevice.expiresAt) - Date.now()).toBeGreaterThan(29.9 * 86_400_000);
    expect((await first({ trustedDevice: trustedDevice.token })).next).toBe("DONE");
    expect((await first({ trustedDevice: trustedDevice.token, password: "wrong-password" })).code).toBe("WRONG_LOGIN");
    expect((await first()).next).toBe("TWO_STEP"); // another computer
    expect((await status()).devices).toMatchObject([{ device: "Chrome on Windows" }]);
    await inA((tx) => tx.refreshToken.updateMany({ where: { schoolId: a.schoolId, audience: "TRUSTED_DEVICE" }, data: { expiresAt: new Date(Date.now() - 1000) } }));
    expect((await first({ trustedDevice: trustedDevice.token })).next).toBe("TWO_STEP");
  });
  it("is only given when asked for, and never with a backup code", async () => {
    const { challenge } = await first();
    expect((await post("two-step", { challenge, code: codeFor(secret) })).body.trustedDevice).toBeNull();
    expect((await post("two-step", { challenge, code: backup[0], trust: true })).body.trustedDevice).toBeNull();
    expect((await status()).devices).toEqual([]);
  });
  it("is not a login, and is worth nothing for another account or school", async () => {
    const { trustedDevice } = await trust();
    expect((await post("refresh", { refreshToken: trustedDevice.token })).status).toBe(401);
    expect((await api.call("GET", "/me", { token: trustedDevice.token })).status).toBe(401);
    expect((await first({ trustedDevice: refreshToken })).next).toBe("TWO_STEP"); // a login is not a trusted computer either
    const { challenge } = await first({}, "b"), s = (await post("two-step/setup", { challenge })).body.secret;
    await post("two-step/confirm", { challenge, code: codeFor(s) });
    expect((await first({ trustedDevice: trustedDevice.token }, "b")).next).toBe("TWO_STEP");
  });
  it.each([
    ["log out everywhere", () => post("logout-all", {}, token)],
    ["the button on the page", () => post("my-two-step/forget-devices", {}, token)],
    ["a new password", async () => {
      await api.mail();
      await api.call("POST", "/auth/forgot-password", { body: { school: { id: a.schoolId }, email: "owner@a.example" } });
      const link = (await api.mail()).find((m) => m.text.includes("#token="))!.text;
      expect((await post("reset-password", { token: /#token=(\S+)/.exec(link)![1], password: PASSWORD })).status).toBe(200);
    }],
  ])("ends with %s", async (_, end) => {
    const { trustedDevice } = await trust();
    await end();
    expect((await first({ trustedDevice: trustedDevice.token })).next).toBe("TWO_STEP");
  });
});

describe("managing it", () => {
  it("needs the password and a code, both right, and stops guessing", async () => {
    for (const body of [{ password: "wrong-password", code: codeFor(secret) }, { password: PASSWORD, code: "000000" }]) {
      for (const path of ["my-two-step/backup-codes", "my-two-step/new-phone"]) expect((await post(path, body, token)).body.code).toBe("WRONG_PROOF");
    }
    expect(await events("TWO_STEP_FAILED")).toBe(4);
    await post("my-two-step/new-phone", { password: PASSWORD, code: "000000" }, token);
    expect((await post("my-two-step/new-phone", { password: PASSWORD, code: codeFor(secret) }, token)).status).toBe(429);
    expect((await status()).backupCodesLeft).toBe(10);
  });
  it("a wrong password does not use up the code", async () => {
    const code = codeFor(secret);
    expect((await post("my-two-step/backup-codes", { password: "wrong-password", code }, token)).status).toBe(401);
    expect((await post("my-two-step/backup-codes", { password: PASSWORD, code }, token)).status).toBe(200);
  });
  it("new backup codes replace the old ones, and the owner is told", async () => {
    const { backupCodes } = (await post("my-two-step/backup-codes", { password: PASSWORD, code: backup[0] }, token)).body;
    expect(backupCodes).toHaveLength(10);
    const { challenge } = await first();
    expect((await post("two-step", { challenge, code: backup[1] })).status).toBe(401);
    expect((await post("two-step", { challenge, code: backupCodes[0] })).status).toBe(200);
    expect((await status()).backupCodesLeft).toBe(9);
    expect(await inA((tx) => tx.notification.count({ where: { schoolId: a.schoolId, userId: a.owner, type: "SECURITY" } }))).toBe(1);
  });
  it("a new phone counts only after its first correct code, and then ends everything else", async () => {
    const { trustedDevice } = await trust(), { challenge: c } = await first(), other = (await post("two-step", { challenge: c, code: codeFor(secret) })).body.accessToken;
    await again();
    const offer = (await post("my-two-step/new-phone", { password: PASSWORD, code: codeFor(secret) }, token)).body;
    expect(JSON.stringify(offer.change)).not.toContain(offer.secret);
    await again();
    expect((await post("my-two-step/new-phone/confirm", { change: offer.change, code: codeFor(secret) }, token)).status).toBe(401); // the old phone's code
    const { challenge } = await first();
    expect((await post("two-step", { challenge, code: codeFor(secret) })).status).toBe(200); // the old phone still works
    const done = await post("my-two-step/new-phone/confirm", { change: offer.change, code: codeFor(offer.secret) }, token);
    expect(done.body.backupCodes).toHaveLength(10);
    expect((await api.call("GET", "/me", { token })).status).toBe(200);
    expect((await api.call("GET", "/me", { token: other })).status).toBe(401);
    expect((await first({ trustedDevice: trustedDevice.token })).next).toBe("TWO_STEP");
    await again();
    const next = (await first()).challenge;
    expect((await post("two-step", { challenge: next, code: codeFor(secret) })).status).toBe(401);
    expect((await post("two-step", { challenge: next, code: backup[5] })).status).toBe(401);
    expect((await post("two-step", { challenge: next, code: codeFor(offer.secret) })).status).toBe(200);
    expect((await post("my-two-step/new-phone/confirm", { change: offer.change, code: codeFor(offer.secret, 1) }, token)).body.code).toBe("START_AGAIN"); // used once
  });
  it("is for owners who are logged in, and only their own", async () => {
    for (const t of [await as("student1"), await as("instructor1")]) {
      expect((await api.call("GET", "/auth/my-two-step", { token: t })).status).toBe(403);
      for (const p of ["backup-codes", "new-phone"]) expect((await post(`my-two-step/${p}`, { password: PASSWORD, code: "000000" }, t)).status).toBe(403);
      expect((await post("my-two-step/forget-devices", {}, t)).status).toBe(403);
    }
    expect((await api.call("GET", "/auth/my-two-step")).status).toBe(401);
  });
});
