"use client";

import { useState, type FormEvent } from "react";
import { Mail } from "lucide-react";

import type { AppLocale } from "@/lib/i18n";
import { getWebDictionary } from "@/lib/i18n/dictionaries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SettingRow } from "@/components/settings/setting-row";

/** Result of a Google switch, carried back to /settings in ?email=. */
export type EmailChangeNotice = "changed" | "in-use" | "same" | "expired" | "failed" | "limited";

/**
 * The sign-in rows of My profile: one per way the account signs in. Rendered
 * inside a divided list, so each piece is a SettingRow with its button on the right.
 */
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
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleError, setGoogleError] = useState("");

  if (!methods.google && !methods.password) return null;

  const noticeText: Record<EmailChangeNotice, string> = {
    changed: copy.emailChanged.replace("{email}", email),
    "in-use": copy.emailInUse,
    same: copy.emailSameGoogle,
    expired: copy.emailSwitchExpired,
    failed: copy.emailChangeFailed,
    limited: copy.emailChangeLimited,
  };

  /**
   * Ask the server to start the switch, then open Google ourselves. A form post
   * that redirects to Google is blocked by the CSP's form-action 'self'.
   */
  async function switchGoogle() {
    setGoogleError("");
    setGoogleBusy(true);
    try {
      const response = await fetch("/api/auth/email-change/google", { method: "POST" });
      const body = (await response.json().catch(() => ({}))) as { url?: string };
      if (response.ok && body.url) {
        // Stay busy: the page is about to leave for Google.
        window.location.assign(body.url);
        return;
      }
      if (response.status === 401) {
        window.location.assign("/login");
        return;
      }
      setGoogleError(response.status === 429 ? copy.emailChangeLimited : copy.emailChangeFailed);
    } catch {
      setGoogleError(copy.emailChangeFailed);
    }
    setGoogleBusy(false);
  }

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
    <>
      {notice ? (
        <div className="py-4 first:pt-0">
          <p
            role={notice === "changed" ? "status" : "alert"}
            className={notice === "changed" ? "text-sm text-foreground" : "text-sm text-destructive"}
          >
            {noticeText[notice]}
          </p>
        </div>
      ) : null}

      {methods.google ? (
        <SettingRow
          title={copy.googleSignInTitle}
          description={copy.switchGoogleDescription}
          action={
            <Button type="button" variant="outline" size="sm" disabled={googleBusy} onClick={switchGoogle}>
              <Mail />
              {googleBusy ? copy.openingGoogle : copy.switchGoogle}
            </Button>
          }
        >
          {googleError ? <p role="alert" className="text-sm text-destructive">{googleError}</p> : null}
        </SettingRow>
      ) : null}

      {methods.password ? (
        <SettingRow
          title={copy.passwordSignInTitle}
          description={copy.changeEmailDescription}
          action={
            open ? null : (
              <Button type="button" variant="outline" size="sm" onClick={() => { setOpen(true); setSentTo(""); }}>
                <Mail />
                {copy.changeEmail}
              </Button>
            )
          }
        >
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
                <span>{copy.confirmWithPassword}</span>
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
          ) : null}
        </SettingRow>
      ) : null}
    </>
  );
}
