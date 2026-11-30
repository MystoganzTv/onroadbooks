import { z } from "zod";
import { getSession } from "@/lib/auth";
import { requestEmailChange } from "@/lib/auth/email-change";
import { sameOriginRequest } from "@/lib/auth/provider";
import { authLimitResponse } from "@/lib/auth/rate-limit";

export const runtime = "nodejs";

/** Password accounts: verify the current password and mail a link to the new address. */
export async function POST(request: Request) {
  if (!sameOriginRequest(request)) return Response.json({ error: "cross-origin" }, { status: 403 });
  const session = await getSession();
  if (!session) return Response.json({ error: "unauthorized" }, { status: 401 });
  const parsed = z.object({
    email: z.string().trim().email().max(320),
    password: z.string().min(1).max(200),
    locale: z.enum(["en", "es"]).default("en"),
  }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid" }, { status: 400 });
  const limited = await authLimitResponse(request, "email-change", session.userId);
  if (limited) return limited;
  try {
    const result = await requestEmailChange({ userId: session.userId, password: parsed.data.password, newEmail: parsed.data.email, locale: parsed.data.locale });
    if (!result.ok) return Response.json({ error: result.reason }, { status: 400 });
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("Email change link unavailable");
    return Response.json({ error: "unavailable" }, { status: 503 });
  }
}
