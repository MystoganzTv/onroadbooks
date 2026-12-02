import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";

import { getSession } from "@/lib/auth";
import { sendAuthEmail } from "@/lib/auth/auth-mail";
import { changePassword, PASSWORD_MAX } from "@/lib/auth/password-change";
import { sameOriginRequest, usingAuthJs } from "@/lib/auth/provider";
import { authLimitResponse } from "@/lib/auth/rate-limit";
import { encodeSession, SESSION_COOKIE, SESSION_COOKIE_OPTIONS, sessionExpiry } from "@/lib/auth/session";

export const runtime = "nodejs";

const body = z.object({
  currentPassword: z.string().min(1).max(PASSWORD_MAX),
  newPassword: z.string().max(PASSWORD_MAX),
});

type Failure = "password" | "same" | "weak" | "unavailable" | "conflict" | "limited" | "session" | "failed";
const fail = (error: Failure, status: number) =>
  NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * A signed-in user changing only their password; the sign-in email is untouched.
 * The change bumps authVersion, which signs out every other browser and the
 * phone; this browser is signed back in with the new password so the owner
 * stays where they are. The account's address is told, like an email change.
 */
export async function POST(request: Request) {
  if (!sameOriginRequest(request)) return fail("failed", 403);
  const session = await getSession();
  if (!session) return fail("session", 401);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("weak", 400);
  const limited = await authLimitResponse(request, "password-change", session.userId);
  if (limited) return limited.status === 429 ? fail("limited", 429) : fail("failed", 503);

  const result = await changePassword({
    userId: session.userId,
    currentPassword: parsed.data.currentPassword,
    newPassword: parsed.data.newPassword,
  });
  if (!result.ok) return fail(result.reason, result.reason === "conflict" ? 409 : 400);

  // Keep this browser signed in under the new authVersion.
  let signedIn = true;
  try {
    if (usingAuthJs()) {
      const { signIn } = await import("@/auth");
      await signIn("credentials", { email: result.email, password: parsed.data.newPassword, redirect: false });
      (await cookies()).set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
    } else {
      const token = await encodeSession({
        userId: session.userId,
        businessId: session.businessId,
        email: result.email,
        authVersion: result.authVersion,
        exp: sessionExpiry(),
      });
      (await cookies()).set(SESSION_COOKIE, token, SESSION_COOKIE_OPTIONS);
    }
  } catch {
    signedIn = false;
  }

  try {
    await sendAuthEmail({
      to: result.email,
      subject: "Your OnRoad Books password was changed · Se cambió tu contraseña de OnRoad Books",
      text: `The password for your OnRoad Books account was just changed and your other devices were signed out. If you did not do this, reset your password right away from the sign-in page and contact OnRoad Books support.\n\nLa contraseña de tu cuenta de OnRoad Books se acaba de cambiar y se cerró la sesión en tus otros dispositivos. Si no fuiste tú, restablece tu contraseña de inmediato desde la página de inicio de sesión y contacta al soporte de OnRoad Books.`,
      idempotencyKey: `password-changed-${randomBytes(16).toString("hex")}`,
    });
  } catch {
    // The change already happened; a mail outage must not report it as failed.
    console.error("Password change notice could not be delivered");
  }

  return NextResponse.json({ ok: true, signedIn }, { headers: { "Cache-Control": "no-store" } });
}
