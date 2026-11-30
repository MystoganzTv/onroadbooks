import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE } from "@/lib/auth/constants";

/**
 * Gate every route at the network boundary.
 *
 * This only checks that a session cookie is present -- the signature and
 * expiry are verified server side by `getSession()` on each page and route,
 * which is where the secret lives. The proxy exists so an unauthenticated
 * request never reaches a page render at all.
 */
const PUBLIC_PATHS = [
  "/forgot-password",
  "/reset-password",
  // Opened from the new address, possibly in a browser with no session.
  "/confirm-email",
  "/login",
  "/setup",
  "/invite/accept",
  "/api/auth",
  "/api/health",
  // The iOS app authenticates with its own Authorization: Bearer token
  // (see src/lib/auth/mobile.ts), never the web session cookie this proxy
  // checks for -- so every /api/mobile/* route, /login included, must pass
  // through here and do its own check, exactly like /api/auth above.
  "/api/mobile",
  // Vercel Cron has no application session cookie. The route performs its
  // own bearer-token check against CRON_SECRET before touching any ledger.
  "/api/cron/monthly-expenses",
  "/api/stripe/webhook",
  "/api/apple/notifications",
  // OnRoad AI (WhatsApp). Meta has no session cookie: the webhook verifies
  // X-Hub-Signature-256, the maintenance route checks CRON_SECRET and the
  // operations route checks ONROAD_AI_ADMIN_TOKEN, each before doing anything.
  "/api/whatsapp",
];

/**
 * The marketing landing page. It is matched exactly and never by prefix --
 * `"/".startsWith` would let the whole application through.
 */
const PUBLIC_EXACT_PATHS = ["/", "/privacy", "/terms", "/support"];

/**
 * Static files served straight off disk: everything in public/ plus the
 * app-router icon routes. A page path never contains a dot, so the extension
 * is a safe test -- and it is deliberately NOT applied under /api/, because
 * that is where uploaded receipts are served from and those stay private.
 *
 * Without this, the brand wordmark 307s to /login and next/image reports
 * "the requested resource isn't a valid image ... received null", because the
 * optimizer fetched an HTML login page instead of a PNG.
 */
function isPublicAsset(pathname: string): boolean {
  return !pathname.startsWith("/api/") && /\.[a-z0-9]+$/i.test(pathname);
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (PUBLIC_EXACT_PATHS.includes(pathname)) {
    return NextResponse.next();
  }

  if (
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  ) {
    return NextResponse.next();
  }

  if (isPublicAsset(pathname)) {
    return NextResponse.next();
  }

  const hasAuthJsCookie =
    process.env.AUTH_PROVIDER === "authjs" &&
    request.cookies
      .getAll()
      .some(
        (cookie) =>
          /^(?:__Secure-)?authjs\.session-token(?:\.\d+)?$/.test(cookie.name) &&
          cookie.value,
      );
  if (hasAuthJsCookie || request.cookies.get(SESSION_COOKIE)?.value) {
    return NextResponse.next();
  }

  // API routes answer, pages redirect.
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
