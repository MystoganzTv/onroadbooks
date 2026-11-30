import "server-only";
import { randomBytes } from "node:crypto";
import { getAuthStore } from "@/lib/db";
import { authLinkOrigin, sendAuthEmail } from "./auth-mail";
import { googleSignInConfigured } from "./google-availability";
import { emailChangeHash, GoogleSwitchRefusedError, hasGoogleIdentity, switchGoogleAccount } from "./identity-store";
import { verifyPassword } from "./session";
import { consumeLinkEmailChange, saveEmailChange } from "./security-store";

/**
 * Changing the address an account signs in with.
 *
 * Two doors, chosen by how the account signs in:
 * - Password accounts confirm with their current password, then open a link
 *   sent to the new address. The address only changes once that link is used.
 * - Google accounts switch to another Google account: the signed-in owner
 *   starts the switch, picks the new account on Google, and its verified
 *   address and subject replace the old ones (see switchGoogleAccount).
 *
 * Either way authVersion is bumped, which signs out every other session, and
 * the previous address is told about the change.
 */

const LINK_TTL_MS = 30 * 60_000;
export const GOOGLE_SWITCH_TTL_SECONDS = 10 * 60;
/** Carries the pending Google switch through Google's redirect; never readable by scripts. */
export const EMAIL_CHANGE_COOKIE = "onroad.email-change";
export const EMAIL_CHANGE_COOKIE_PATH = "/api/auth/callback/google";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const isEmailChangeToken = (token: string) => TOKEN_PATTERN.test(token);

export type SignInMethods = { password: boolean; google: boolean };

export async function signInMethods(userId: string): Promise<SignInMethods> {
  const account = await getAuthStore().findUserById(userId);
  if (!account) return { password: false, google: false };
  const google = process.env.DATA_SOURCE === "neon" && googleSignInConfigured()
    ? await hasGoogleIdentity(userId).catch(() => false)
    : false;
  return { password: account.passwordHash.startsWith("scrypt$"), google };
}

export type LinkRequestResult =
  | { ok: true }
  | { ok: false; reason: "password" | "same" | "unavailable" };

type LinkSender = (email: string, token: string, locale: "en" | "es") => Promise<void>;
type ChangedNotice = (previousEmail: string, email: string) => Promise<void>;

async function deliverLink(email: string, token: string, locale: "en" | "es") {
  const url = new URL("/confirm-email", authLinkOrigin());
  url.hash = `token=${token}`;
  const spanish = locale === "es";
  await sendAuthEmail({
    to: email,
    subject: spanish ? "Confirma tu nuevo correo de OnRoad Books" : "Confirm your new OnRoad Books email",
    text: spanish
      ? `Para usar este correo en tu cuenta de OnRoad Books, abre este enlace:\n${url}\n\nCaduca en 30 minutos y solo se puede usar una vez. Si no lo pediste, ignora este correo: tu cuenta no cambia.`
      : `To use this address for your OnRoad Books account, open this link:\n${url}\n\nIt expires in 30 minutes and can only be used once. If you did not ask for this, ignore this email: nothing changes.`,
    idempotencyKey: `email-change-${emailChangeHash(token)}`,
  });
}

/** Sent to the old address in both languages: we cannot know which it reads. */
async function deliverChangedNotice(previousEmail: string, email: string) {
  await sendAuthEmail({
    to: previousEmail,
    subject: "Your OnRoad Books email was changed · Se cambió tu correo de OnRoad Books",
    text: `The email for your OnRoad Books account is now ${email}. You no longer sign in with ${previousEmail}. If you did not make this change, contact OnRoad Books support right away.\n\nEl correo de tu cuenta de OnRoad Books ahora es ${email}. Ya no inicias sesión con ${previousEmail}. Si no hiciste este cambio, contacta de inmediato al soporte de OnRoad Books.`,
    idempotencyKey: `email-changed-${randomBytes(16).toString("hex")}`,
  });
}

async function notifyQuietly(notify: ChangedNotice, previousEmail: string, email: string) {
  // The change already happened; a mail outage must not report it as failed.
  try { await notify(previousEmail, email); }
  catch { console.error("Email change notice could not be delivered"); }
}

/**
 * Password accounts: verify the current password, then mail a link to the new
 * address. An address that already belongs to another account gets the same
 * answer and no mail, so this cannot be used to probe who has an account.
 */
export async function requestEmailChange(
  input: { userId: string; password: string; newEmail: string; locale: "en" | "es" },
  send: LinkSender = deliverLink,
): Promise<LinkRequestResult> {
  const store = getAuthStore();
  const account = await store.findUserById(input.userId);
  if (!account || !account.passwordHash.startsWith("scrypt$")) return { ok: false, reason: "unavailable" };
  if (!(await verifyPassword(input.password, account.passwordHash))) return { ok: false, reason: "password" };
  const newEmail = input.newEmail.trim().toLowerCase();
  if (newEmail === account.email.toLowerCase()) return { ok: false, reason: "same" };
  const holder = await store.findUserByEmail(newEmail);
  if (holder && holder.id !== account.id) return { ok: true };
  const token = randomBytes(32).toString("base64url");
  await saveEmailChange(emailChangeHash(token), {
    userId: account.id,
    authVersion: account.authVersion ?? 0,
    method: "link",
    newEmail,
    expiresAt: Date.now() + LINK_TTL_MS,
  });
  await send(newEmail, token, input.locale);
  return { ok: true };
}

/** Opens the link from the new address. Returns the new address, or null. */
export async function confirmEmailChange(token: string, notify: ChangedNotice = deliverChangedNotice) {
  if (!isEmailChangeToken(token)) return null;
  const changed = await consumeLinkEmailChange(emailChangeHash(token));
  if (!changed) return null;
  await notifyQuietly(notify, changed.previousEmail, changed.email);
  return { email: changed.email };
}

/**
 * Google accounts: record a short-lived pending switch for the signed-in user
 * and return the token to carry through Google in an httpOnly cookie.
 */
export async function startGoogleSwitch(userId: string): Promise<string | null> {
  const account = await getAuthStore().findUserById(userId);
  if (!account || !(await signInMethods(userId)).google) return null;
  const token = randomBytes(32).toString("base64url");
  await saveEmailChange(emailChangeHash(token), {
    userId: account.id,
    authVersion: account.authVersion ?? 0,
    method: "google",
    newEmail: null,
    expiresAt: Date.now() + GOOGLE_SWITCH_TTL_SECONDS * 1000,
  });
  return token;
}

/** Called from the Google sign-in callback when a switch cookie is present. */
export async function completeGoogleSwitch(
  token: string,
  profile: unknown,
  signedInUserId: string | null,
  notify: ChangedNotice = deliverChangedNotice,
) {
  if (!isEmailChangeToken(token)) throw new GoogleSwitchRefusedError("expired");
  const switched = await switchGoogleAccount(token, profile, signedInUserId);
  if (switched.previousEmail !== switched.user.email)
    await notifyQuietly(notify, switched.previousEmail, switched.user.email);
  return switched.user;
}
