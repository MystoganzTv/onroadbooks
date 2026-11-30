import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { DatabaseExecutor } from "../../src/lib/db/drizzle-queries";
import { DrizzleAuthStore } from "../../src/lib/db/drizzle-store";
import { authIdentity, authInvitation, emailChange } from "../../src/db/schema";
import {
  createInvitation,
  acceptInvitation,
  resolveGoogleIdentity,
  invitationHash,
  emailChangeHash,
  switchGoogleAccount,
} from "../../src/lib/auth/identity-store";
import { verifyPassword } from "../../src/lib/auth/session";

export async function authRepositoryContract(db: DatabaseExecutor) {
  const prefix = randomUUID();
  const store = new DrizzleAuthStore(async () => db);
  const profile = {
    sub: `google-${prefix}`,
    email: `google-${prefix}@example.test`,
    email_verified: true,
    name: "Google Owner",
  };
  await assert.rejects(
    resolveGoogleIdentity({ ...profile, email_verified: false }, db),
  );
  const google = await resolveGoogleIdentity(profile, db);
  assert.equal(google.isNew, true);
  assert.equal(google.passwordHash, "oauth$google");
  assert.equal((await resolveGoogleIdentity(profile, db)).id, google.id);
  // The subject, not a mutable email address, owns the existing linkage.
  assert.equal(
    (
      await resolveGoogleIdentity(
        { ...profile, email: `changed-${prefix}@example.test` },
        db,
      )
    ).id,
    google.id,
  );
  await assert.rejects(
    resolveGoogleIdentity({ ...profile, sub: `imposter-${prefix}` }, db),
    /not linked/,
  );
  const owner = await store.createOwner({
    email: `password-${prefix}@example.test`,
    passwordHash: "scrypt$existing-hash-preserved",
  });
  await assert.rejects(
    resolveGoogleIdentity(
      { ...profile, email: owner.email, sub: `password-${prefix}` },
      db,
    ),
    /not linked/,
  );
  await db
    .insert(authIdentity)
    .values({
      id: randomUUID(),
      userId: owner.id,
      provider: "google",
      subject: `migrated-${prefix}`,
    });
  assert.equal(
    (
      await resolveGoogleIdentity(
        { ...profile, email: owner.email, sub: `migrated-${prefix}` },
        db,
      )
    ).id,
    owner.id,
  );
  assert.equal(
    (await store.findUserById(owner.id))?.passwordHash,
    owner.passwordHash,
  );

  const member = await store.createMember({
    businessId: owner.businessId,
    email: `invite-${prefix}@example.test`,
    role: "BOOKKEEPER",
  });
  const first = await createInvitation(member.id, db);
  const [stored] = await db
    .select()
    .from(authInvitation)
    .where(eq(authInvitation.userId, member.id));
  assert.equal(stored.tokenHash, invitationHash(first.token));
  assert.notEqual(stored.tokenHash, first.token);
  assert.ok(stored.expiresAt.getTime() > Date.now());
  const second = await createInvitation(member.id, db);
  await assert.rejects(
    acceptInvitation(
      { token: first.token, password: "test-invite-password" },
      db,
    ),
  );
  await assert.rejects(
    acceptInvitation({ token: second.token, password: "short" }, db),
  );
  assert.equal(
    (
      await db
        .select()
        .from(authInvitation)
        .where(eq(authInvitation.userId, member.id))
    ).length,
    1,
  );
  const joined = await acceptInvitation(
    { token: second.token, password: "test-invite-password" },
    db,
  );
  assert.equal(joined.id, member.id);
  assert.equal(joined.businessId, owner.businessId);
  assert.equal(joined.role, "BOOKKEEPER");
  assert.ok(joined.joinedAt);
  assert.ok(await verifyPassword("test-invite-password", joined.passwordHash));
  await assert.rejects(
    acceptInvitation(
      { token: second.token, password: "test-invite-password" },
      db,
    ),
  );
  await assert.rejects(createInvitation(owner.id, db));
  await assert.rejects(createInvitation(member.id, db));

  const expired = await store.createMember({
    businessId: owner.businessId,
    email: `expired-${prefix}@example.test`,
    role: "VIEWER",
  });
  const expiredToken = await createInvitation(expired.id, db);
  await db
    .update(authInvitation)
    .set({ expiresAt: new Date(Date.now() - 1000) })
    .where(eq(authInvitation.userId, expired.id));
  await assert.rejects(
    acceptInvitation(
      { token: expiredToken.token, password: "test-invite-password" },
      db,
    ),
  );
  assert.equal((await store.findUserById(expired.id))?.joinedAt, null);
  await store.removeMember(expired.id, owner.businessId);
  assert.equal(
    (
      await db
        .select()
        .from(authInvitation)
        .where(eq(authInvitation.userId, expired.id))
    ).length,
    0,
  );

  const googleMember = await store.createMember({
    businessId: owner.businessId,
    email: `google-member-${prefix}@example.test`,
    role: "VIEWER",
  });
  const unused = await createInvitation(googleMember.id, db);
  const linked = await resolveGoogleIdentity(
    { ...profile, sub: `member-${prefix}`, email: googleMember.email },
    db,
  );
  assert.equal(linked.id, googleMember.id);
  assert.equal(linked.role, "VIEWER");
  assert.equal(linked.isNew, false);
  await assert.rejects(
    acceptInvitation(
      { token: unused.token, password: "test-invite-password" },
      db,
    ),
  );
  // Moving an account to another Google account. A pending "google" change is
  // what the signed-in owner starts; each refusal must leave it unspent.
  const pendingSwitch = async (userId: string, authVersion: number, ttl = 60_000) => {
    const token = randomBytes(32).toString("base64url");
    const row = {
      tokenHash: emailChangeHash(token),
      userId,
      authVersion,
      method: "google",
      newEmail: null,
      expiresAt: new Date(Date.now() + ttl),
    };
    // One pending change per user, replaced like saveEmailChange does.
    await db.insert(emailChange).values(row).onConflictDoUpdate({ target: emailChange.userId, set: row });
    return token;
  };
  const googleNow = (await store.findUserById(google.id))!;
  const switchProfile = {
    sub: `switched-${prefix}`,
    email: `Switched-${prefix}@Example.test`,
    email_verified: true,
    name: "Switched Owner",
  };
  await assert.rejects(
    switchGoogleAccount(await pendingSwitch(google.id, googleNow.authVersion ?? 0, -1000), switchProfile, google.id, db),
    /expired/,
  );
  await assert.rejects(
    switchGoogleAccount(await pendingSwitch(google.id, (googleNow.authVersion ?? 0) + 7), switchProfile, google.id, db),
    /expired/,
    "a change since the request voids the switch",
  );
  const refusedToken = await pendingSwitch(google.id, googleNow.authVersion ?? 0);
  await assert.rejects(
    switchGoogleAccount(refusedToken, { ...switchProfile, sub: `migrated-${prefix}` }, google.id, db),
    /in-use/,
    "a Google account linked to other books is never taken over",
  );
  await assert.rejects(
    switchGoogleAccount(refusedToken, { ...switchProfile, email: owner.email }, google.id, db),
    /in-use/,
    "an address that belongs to another account is never taken over",
  );
  await assert.rejects(
    switchGoogleAccount(refusedToken, { ...profile, email: googleNow.email }, google.id, db),
    /same/,
  );
  await assert.rejects(
    switchGoogleAccount(refusedToken, { ...switchProfile, email_verified: false }, google.id, db),
  );
  await assert.rejects(
    switchGoogleAccount(refusedToken, switchProfile, null, db),
    /expired/,
    "the browser must still be signed in",
  );
  await assert.rejects(
    switchGoogleAccount(refusedToken, switchProfile, owner.id, db),
    /expired/,
    "and signed in as the person who started the switch",
  );
  assert.equal((await store.findUserById(google.id))?.email, googleNow.email);
  const switched = await switchGoogleAccount(refusedToken, switchProfile, google.id, db);
  assert.equal(switched.previousEmail, googleNow.email);
  assert.equal(switched.user.id, google.id);
  assert.equal(switched.user.email, `switched-${prefix}@example.test`);
  assert.equal(switched.user.authVersion, (googleNow.authVersion ?? 0) + 1);
  assert.equal(switched.user.passwordHash, google.passwordHash);
  await assert.rejects(switchGoogleAccount(refusedToken, switchProfile, google.id, db), /expired/, "single use");
  const googleLinks = await db.select().from(authIdentity).where(eq(authIdentity.userId, google.id));
  assert.deepEqual(googleLinks.map((row) => row.subject), [`switched-${prefix}`]);
  assert.equal((await resolveGoogleIdentity(switchProfile, db)).id, google.id);
  // The previous Google account no longer opens these books.
  const previousGoogle = await resolveGoogleIdentity(profile, db);
  assert.notEqual(previousGoogle.id, google.id);
  assert.equal(previousGoogle.isNew, true);
  await store.deleteAccount(previousGoogle.id, previousGoogle.businessId);

  await store.deleteAccount(owner.id, owner.businessId);
  assert.equal(await store.findUserById(member.id), null);
  assert.equal(
    (
      await db
        .select()
        .from(authIdentity)
        .where(eq(authIdentity.userId, owner.id))
    ).length,
    0,
  );
  assert.equal(
    (
      await db
        .select()
        .from(authIdentity)
        .where(eq(authIdentity.userId, googleMember.id))
    ).length,
    0,
  );
  await store.deleteAccount(google.id, google.businessId);
}
