import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import {
  EMAIL_CHANGE_COOKIE,
  EMAIL_CHANGE_COOKIE_PATH,
  GOOGLE_SWITCH_TTL_SECONDS,
  startGoogleSwitch,
} from "@/lib/auth/email-change";
import { sameOriginRequest } from "@/lib/auth/provider";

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
 *
 * No rate limit here on purpose: the caller is already signed in, nothing
 * changes until they authenticate with Google itself, and each start replaces
 * the one pending switch per user (EmailChange is keyed by userId), so repeated
 * clicks cannot pile anything up. The password door (/api/auth/email-change)
 * keeps its limit: it checks a password and mails arbitrary addresses.
 */
export async function POST(request: Request) {
  if (!sameOriginRequest(request)) return reply({ error: "failed" }, 403);
  const session = await getSession();
  if (!session) return reply({ error: "session" }, 401);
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
