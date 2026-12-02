import "server-only";
import { getAuthStore } from "@/lib/db";
import { hashPassword, verifyPassword } from "./session";
import { changePasswordHash } from "./security-store";

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;

export type PasswordChangeResult =
  | { ok: true; email: string; authVersion: number }
  | { ok: false; reason: "password" | "same" | "weak" | "unavailable" | "conflict" };

/**
 * A signed-in user changing their own password. The current password is
 * required, so a borrowed unlocked session cannot lock the owner out. Bumping
 * authVersion signs out every other browser and the phone; the caller signs
 * this browser back in with the new password.
 */
export async function changePassword(input: { userId: string; currentPassword: string; newPassword: string }): Promise<PasswordChangeResult> {
  if (input.newPassword.length < PASSWORD_MIN || input.newPassword.length > PASSWORD_MAX) return { ok: false, reason: "weak" };
  const account = await getAuthStore().findUserById(input.userId);
  if (!account || !account.passwordHash.startsWith("scrypt$")) return { ok: false, reason: "unavailable" };
  if (!(await verifyPassword(input.currentPassword, account.passwordHash))) return { ok: false, reason: "password" };
  if (await verifyPassword(input.newPassword, account.passwordHash)) return { ok: false, reason: "same" };
  const authVersion = account.authVersion ?? 0;
  const changed = await changePasswordHash(account.id, authVersion, await hashPassword(input.newPassword));
  if (!changed) return { ok: false, reason: "conflict" };
  return { ok: true, email: account.email, authVersion: authVersion + 1 };
}
