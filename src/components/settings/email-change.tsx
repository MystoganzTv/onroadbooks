"use client";

import { useState, type FormEvent } from "react";
import { Mail } from "lucide-react";

import type { AppLocale } from "@/lib/i18n";
import { getWebDictionary } from "@/lib/i18n/dictionaries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Result of a Google switch, carried back to /settings in ?email=. */
export type EmailChangeNotice = "changed" | "in-use" | "same" | "expired" | "failed" | "limited";

export function EmailChange({
  email,
  methods,
  notice,
  locale,
}: {
  email: string;
  methods: { password: boolean; google: boolean };
  notice: EmailChangeNotice | null;
  locale: AppLocale;
}) {
  const copy = getWebDictionary(locale).settings;
  const [open, setOpen] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sentTo, setSentTo] = useState("");

  if (!methods.google && !methods.password) return null;

  const noticeText: Record<EmailChangeNotice, string> = {
    changed: copy.emailChanged.replace("{email}", email),
    "in-use": copy.emailInUse,
    same: copy.emailSameGoogle,
    expired: copy.emailSwitchExpired,
    failed: copy.emailChangeFailed,
    limited: copy.emailChangeLimited,
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/auth/email-change", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: newEmail, password, locale }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setError(
          response.status === 429 ? copy.emailChangeLimited
            : body.error === "password" ? copy.emailWrongPassword
              : body.error === "same" ? copy.emailSame
                : copy.emailChangeFailed,
        );
        return;
      }
      setSentTo(newEmail.trim().toLowerCase());
      setOpen(false);
      setNewEmail("");
      setPassword("");
    } catch {
      setError(copy.emailChangeFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 border-t border-border pt-4">
      {notice ? (
        <p
          role={notice === "changed" ? "status" : "alert"}
          className={notice === "changed" ? "text-sm text-foreground" : "text-sm text-destructive"}
        >
          {noticeText[notice]}
        </p>
      ) : null}

      {methods.google ? (
        <form
          method="post"
          action="/api/auth/email-change/google"
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <p className="max-w-prose text-xs leading-relaxed text-muted-foreground">
            {copy.switchGoogleDescription}
          </p>
          <Button type="submit" variant="outline" size="sm">
            <Mail />
            {copy.switchGoogle}
          </Button>
        </form>
      ) : null}

      {methods.password ? (
        <>
          {sentTo ? (
            <p role="status" className="text-sm text-foreground">
              {copy.emailLinkSent.replace("{email}", sentTo)}
            </p>
          ) : null}
          {open ? (
            <form onSubmit={submit} className="grid gap-3 sm:max-w-sm">
              <label className="block space-y-1.5 text-sm">
                <span>{copy.newEmail}</span>
                <Input
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={320}
                  value={newEmail}
                  onChange={(event) => setNewEmail(event.target.value)}
                />
              </label>
              <label className="block space-y-1.5 text-sm">
                <span>{copy.currentPassword}</span>
                <Input
                  type="password"
                  autoComplete="current-password"
                  required
                  maxLength={200}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
              {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
              <div className="flex gap-2">
                <Button type="submit" size="sm" disabled={busy}>
                  {copy.sendConfirmation}
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => { setOpen(false); setError(""); }}>
                  {copy.emailChangeCancel}
                </Button>
              </div>
            </form>
          ) : (
            <Button type="button" variant="outline" size="sm" onClick={() => { setOpen(true); setSentTo(""); }}>
              <Mail />
              {copy.changeEmail}
            </Button>
          )}
        </>
      ) : null}
    </div>
  );
}
