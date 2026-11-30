import { z } from "zod";
import { confirmEmailChange } from "@/lib/auth/email-change";
import { sameOriginRequest } from "@/lib/auth/provider";
import { authLimitResponse } from "@/lib/auth/rate-limit";

export const runtime = "nodejs";

/** The link from the new address. No session needed: it may open in another browser. */
export async function POST(request: Request) {
  if (!sameOriginRequest(request)) return Response.json({ error: "cross-origin" }, { status: 403 });
  const limited = await authLimitResponse(request, "email-change-confirm");
  if (limited) return limited;
  const parsed = z.object({ token: z.string().max(100) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "expired" }, { status: 400 });
  try {
    const changed = await confirmEmailChange(parsed.data.token);
    if (!changed) return Response.json({ error: "expired" }, { status: 400 });
    return Response.json({ ok: true, email: changed.email }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503 });
  }
}
