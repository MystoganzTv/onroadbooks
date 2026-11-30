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

/**
 * Google accounts: start a switch to another Google account. Submitted as a
 * form so the browser follows the redirect to Google's account chooser; the
 * sign-in callback finishes the switch (see completeGoogleSwitch in auth.ts).
 */
export async function POST(request: Request) {
  const origin = new URL(request.url).origin;
  const back = (status: string) =>
    NextResponse.redirect(new URL(`/settings?section=profile&email=${status}`, origin), 303);
  if (!sameOriginRequest(request)) return back("failed");
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/login", origin), 303);
  const limited = await authLimitResponse(request, "email-change", session.userId);
  if (limited) return back("limited");
  try {
    const token = await startGoogleSwitch(session.userId);
    if (!token) return back("failed");
    const { signIn } = await import("@/auth");
    const destination = await signIn("google", {
      redirect: false,
      redirectTo: "/settings?section=profile&email=changed",
    });
    const response = NextResponse.redirect(destination, 303);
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
    return back("failed");
  }
}
