import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import {
  EMAIL_CHANGE_COOKIE,
  EMAIL_CHANGE_COOKIE_PATH,
  GOOGLE_SWITCH_TTL_SECONDS,
  startGoogleSwitch,
} from "@/lib/auth/email-change";
import { sameOriginRequest } from "@/lib/auth/provider";
import { authLimitResponse } from "@/lib/auth/rate-limit";

export const runtime = "nodejs";

const reply = (body: { url: string } | { error: "failed" | "session" | "limited" }, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Google accounts: start a switch to another Google account.
 *
 * Called with fetch and answered with the Google URL, which the page then opens
 * as a top-level navigation. It is deliberately NOT a form post that redirects:
 * the site CSP has `form-action 'self'`, and Chrome enforces that on every
 * redirect after a form submit, so a 303 to accounts.google.com was silently
 * blocked — the button looked dead while each click still spent a rate-limit
 * attempt. The sign-in callback finishes the switch (completeGoogleSwitch in auth.ts).
 */
export async function POST(request: Request) {
  if (!sameOriginRequest(request)) return reply({ error: "failed" }, 403);
  const session = await getSession();
  if (!session) return reply({ error: "session" }, 401);
  const limited = await authLimitResponse(request, "email-change", session.userId);
  if (limited) return limited.status === 429 ? reply({ error: "limited" }, 429) : reply({ error: "failed" }, 503);
  try {
    const token = await startGoogleSwitch(session.userId);
    if (!token) return reply({ error: "failed" }, 400);
    const { signIn } = await import("@/auth");
    const destination: string = await signIn("google", {
      redirect: false,
      redirectTo: "/settings?section=profile&email=changed",
    });
    const response = reply({ url: destination });
    response.cookies.set(EMAIL_CHANGE_COOKIE, token, {
      httpOnly: true,
      // Google returns with a top-level GET, which Lax cookies accompany.
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: EMAIL_CHANGE_COOKIE_PATH,
      maxAge: GOOGLE_SWITCH_TTL_SECONDS,
    });
    return response;
  } catch {
    console.error("Google account switch could not start");
    return reply({ error: "failed" }, 500);
  }
}
