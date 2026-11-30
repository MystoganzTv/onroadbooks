"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { getWebDictionary } from "@/lib/i18n/dictionaries";
import type { AppLocale } from "@/lib/i18n";
import { Button } from "@/components/ui/button";

/**
 * Opened from the link mailed to the new address. The token rides in the URL
 * fragment, so it never reaches server logs or a Referer header; confirming
 * takes a click, so mail scanners that prefetch links cannot spend it.
 */
export function EmailConfirmation({ locale }: { locale: AppLocale }) {
  const copy = getWebDictionary(locale).auth;
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const fragmentToken = new URLSearchParams(window.location.hash.slice(1)).get("token");
    if (fragmentToken) setToken(fragmentToken);
    window.history.replaceState(null, "", window.location.pathname);
    setReady(true);
  }, []);
  async function confirm() {
    setError(""); setBusy(true);
    try {
      const response = await fetch("/api/auth/email-change/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
      const body = (await response.json().catch(() => ({}))) as { email?: string };
      if (!response.ok || !body.email) {
        setError(response.status === 429 ? copy.recoveryLimited : response.status === 400 ? copy.emailConfirmExpired : copy.recoveryFailed);
        return;
      }
      setConfirmed(body.email); setToken("");
    } catch { setError(copy.recoveryConnection); }
    finally { setBusy(false); }
  }
  return <main className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
    <section className="w-full max-w-md space-y-6 rounded-xl border bg-card p-7">
      <Link href="/" className="font-semibold">OnRoad Books</Link>
      <h1 className="text-2xl font-semibold">{copy.confirmEmailTitle}</h1>
      {confirmed
        ? <p role="status" className="text-sm text-muted-foreground">{copy.emailConfirmed.replace("{email}", confirmed)}</p>
        : <>
          {ready && !token && !error ? <p className="text-sm text-muted-foreground">{copy.emailConfirmExpired}</p> : null}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="button" className="w-full" disabled={busy || !token} onClick={confirm}>{busy ? copy.recoveryWorking : copy.confirmEmailAction}</Button>
        </>}
      <Link href="/login" className="block text-sm text-primary underline">{copy.backSignIn}</Link>
    </section>
  </main>;
}
