import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { getAuthStore } from "../db";
import { confirmEmailChange, requestEmailChange, signInMethods, startGoogleSwitch } from "../auth/email-change";
import { emailChangeHash } from "../auth/identity-store";
import { saveEmailChange, securityPool } from "../auth/security-store";
import { encodeSession, hashPassword, sessionExpiry } from "../auth/session";
import { getMobileSession } from "../auth/mobile";
import type { User } from "../types";

// The legacy Prisma backend predates email changes and has no EmailChange
// table; the JSON store and Neon (production) are the two that carry them.
const unsupported = process.env.ONROAD_TEST_BACKEND === "prisma";
const options = { skip: unsupported ? "no EmailChange table on the Prisma backend" : false };

let directory: string;
let owner: User;
let other: User;
const password = "Current-password-2026";

before(async () => {
  if (unsupported) return;
  directory = await mkdtemp(path.join(tmpdir(), "onroad-email-change-"));
  process.env.ONROAD_DATA_DIR = directory;
  process.env.AUTH_SECRET = "email-change-tests-only-at-least-thirty-two-chars";
  process.env.DATA_SOURCE = process.env.ONROAD_TEST_BACKEND === "drizzle" ? "neon" : "json";
  owner = await getAuthStore().createOwner({ email: `owner-${randomUUID()}@example.test`, name: "Owner", businessName: "Disposable", passwordHash: await hashPassword(password), plan: "OWNER" });
  other = await getAuthStore().createOwner({ email: `other-${randomUUID()}@example.test`, name: "Other", businessName: "Other", passwordHash: await hashPassword(password), plan: "OWNER" });
});
after(async () => { if (unsupported) return; if (securityPool()) await securityPool()!.end(); await rm(directory, { recursive: true, force: true }); });

const capture = () => {
  const sent: Array<{ email: string; token: string }> = [];
  return { sent, send: async (email: string, token: string) => { sent.push({ email, token }); } };
};

test("the current password, a different address and a free address are all required before a link is sent", options, async () => {
  const mail = capture();
  assert.deepEqual(await requestEmailChange({ userId: owner.id, password: "wrong-password-0000", newEmail: "new@example.test", locale: "en" }, mail.send), { ok: false, reason: "password" });
  assert.deepEqual(await requestEmailChange({ userId: owner.id, password, newEmail: owner.email.toUpperCase(), locale: "en" }, mail.send), { ok: false, reason: "same" });
  // Same answer as success, but nothing is mailed: no probing for accounts.
  assert.deepEqual(await requestEmailChange({ userId: owner.id, password, newEmail: other.email, locale: "en" }, mail.send), { ok: true });
  assert.equal(mail.sent.length, 0);
  assert.equal((await getAuthStore().findUserById(owner.id))?.email, owner.email);
});

test("a confirmed link moves the sign-in address, is single use, replaces older links and signs out other sessions", options, async () => {
  const oldSession = await encodeSession({ userId: owner.id, businessId: owner.businessId, email: owner.email, exp: sessionExpiry() });
  const request = new Request("https://example.test", { headers: { authorization: `Bearer ${oldSession}` } });
  assert.ok(await getMobileSession(request));

  const mail = capture();
  const target = `moved-${randomUUID()}@example.test`;
  await requestEmailChange({ userId: owner.id, password, newEmail: "first-choice@example.test", locale: "en" }, mail.send);
  await requestEmailChange({ userId: owner.id, password, newEmail: ` ${target.toUpperCase()} `, locale: "es" }, mail.send);
  assert.equal(mail.sent.length, 2);
  assert.equal(mail.sent[1].email, target);
  // Nothing changes until the new address proves it receives mail.
  assert.equal((await getAuthStore().findUserById(owner.id))?.email, owner.email);

  const notices: Array<[string, string]> = [];
  const notify = async (previous: string, next: string) => { notices.push([previous, next]); };
  assert.equal(await confirmEmailChange(mail.sent[0].token, notify), null, "the replaced link is dead");
  const outcomes = await Promise.all([confirmEmailChange(mail.sent[1].token, notify), confirmEmailChange(mail.sent[1].token, notify)]);
  assert.deepEqual(outcomes.filter(Boolean), [{ email: target }]);
  assert.deepEqual(notices, [[owner.email, target]]);

  const moved = await getAuthStore().findUserById(owner.id);
  assert.equal(moved?.email, target);
  assert.equal(moved?.authVersion, 1);
  assert.equal((await getAuthStore().findUserByEmail(target))?.id, owner.id);
  assert.equal(await getAuthStore().findUserByEmail(owner.email), null);
  assert.equal(await getMobileSession(request), null);
  owner = moved!;
});

test("expired, malformed and stale links change nothing; a taken address is refused at confirmation too", options, async () => {
  const expired = "E".repeat(43);
  await saveEmailChange(emailChangeHash(expired), { userId: owner.id, authVersion: owner.authVersion ?? 0, method: "link", newEmail: "late@example.test", expiresAt: Date.now() - 1000 });
  assert.equal(await confirmEmailChange(expired, async () => {}), null);
  assert.equal(await confirmEmailChange("malformed", async () => {}), null);

  const stale = "S".repeat(43);
  await saveEmailChange(emailChangeHash(stale), { userId: owner.id, authVersion: (owner.authVersion ?? 0) - 1, method: "link", newEmail: "stale@example.test", expiresAt: Date.now() + 60_000 });
  assert.equal(await confirmEmailChange(stale, async () => {}), null, "a password reset or earlier change voids the link");

  const raced = "R".repeat(43);
  await saveEmailChange(emailChangeHash(raced), { userId: owner.id, authVersion: owner.authVersion ?? 0, method: "link", newEmail: other.email, expiresAt: Date.now() + 60_000 });
  assert.equal(await confirmEmailChange(raced, async () => {}), null);

  const google = "G".repeat(43);
  await saveEmailChange(emailChangeHash(google), { userId: owner.id, authVersion: owner.authVersion ?? 0, method: "google", newEmail: null, expiresAt: Date.now() + 60_000 });
  assert.equal(await confirmEmailChange(google, async () => {}), null, "a Google switch token is not a link");
  assert.equal((await getAuthStore().findUserById(owner.id))?.email, owner.email);
});

test("Google-only accounts cannot use the password link, and the Google switch needs a linked Google identity", options, async () => {
  const google = await getAuthStore().createOwner({ email: `google-${randomUUID()}@example.test`, name: "Google", businessName: "Google", passwordHash: "oauth$google", plan: "OWNER" });
  assert.deepEqual(await requestEmailChange({ userId: google.id, password: "anything-at-all", newEmail: "x@example.test", locale: "en" }, async () => { throw new Error("must not send"); }), { ok: false, reason: "unavailable" });
  assert.deepEqual(await signInMethods(google.id), { password: false, google: false });
  assert.deepEqual(await signInMethods(owner.id), { password: true, google: false });
  assert.equal(await startGoogleSwitch(google.id), null);
});
