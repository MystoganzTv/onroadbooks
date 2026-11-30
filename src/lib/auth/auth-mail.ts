import "server-only";

/** The public origin auth links point at. HTTPS is mandatory in production. */
export function authLinkOrigin(): string {
  const origin = process.env.AUTH_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (!origin) throw new Error("Account email is unavailable");
  const url = new URL(origin);
  if (process.env.NODE_ENV === "production" && url.protocol !== "https:") throw new Error("HTTPS required");
  return url.origin;
}

/** Plain-text account email through Resend, the same sender password recovery uses. */
export async function sendAuthEmail(message: { to: string; subject: string; text: string; idempotencyKey: string }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("Account email is unavailable");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": message.idempotencyKey },
    body: JSON.stringify({
      from: process.env.AUTH_EMAIL_FROM || "OnRoad Books <no-reply@onroadbooks.com>",
      to: message.to,
      subject: message.subject,
      text: message.text,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error("Account email delivery failed");
}
