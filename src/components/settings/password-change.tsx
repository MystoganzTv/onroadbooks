"use client";

import { useState, type FormEvent } from "react";
import { KeyRound } from "lucide-react";

import type { AppLocale } from "@/lib/i18n";
import { getWebDictionary } from "@/lib/i18n/dictionaries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SettingRow } from "@/components/settings/setting-row";

/** Must match PASSWORD_MIN in src/lib/auth/password-change.ts. */
const PASSWORD_MIN = 10;

/** My profile row for changing only the password; the sign-in email stays as it is. */
export function PasswordChange({ locale }: { locale: AppLocale }) {
  const copy = getWebDictionary(locale).settings;
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  function close() {
    setOpen(false);
    setCurrent("");
    setNext("");
    setRepeat("");
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (next.length < PASSWORD_MIN) return setError(copy.passwordTooShort.replace("{count}", String(PASSWORD_MIN)));
    if (next !== repeat) return setError(copy.passwordMismatch);
    setBusy(true);
    try {
      const response = await fetch("/api/auth/password-change", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string; signedIn?: boolean };
      if (!response.ok) {
        if (response.status === 401) return window.location.assign("/login");
        setError(
          body.error === "limited" ? copy.emailChangeLimited
            : body.error === "password" ? copy.emailWrongPassword
              : body.error === "same" ? copy.passwordSameAsOld
                : body.error === "weak" ? copy.passwordTooShort.replace("{count}", String(PASSWORD_MIN))
                  : copy.passwordChangeFailed,
        );
        return;
      }
      // If this browser could not be signed back in, send the owner to log in with the new password.
      if (body.signedIn === false) return window.location.assign("/login");
      close();
      setDone(true);
    } catch {
      setError(copy.passwordChangeFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingRow
      title={copy.passwordTitle}
      description={copy.passwordDescription}
      action={
        open ? null : (
          <Button type="button" variant="outline" size="sm" onClick={() => { setOpen(true); setDone(false); }}>
            <KeyRound />
            {copy.changePassword}
          </Button>
        )
      }
    >
      {done ? <p role="status" className="text-sm text-foreground">{copy.passwordChanged}</p> : null}
      {open ? (
        <form onSubmit={submit} className="grid gap-3 sm:max-w-sm">
          <label className="block space-y-1.5 text-sm">
            <span>{copy.currentPassword}</span>
            <Input type="password" autoComplete="current-password" required maxLength={200} value={current} onChange={(event) => setCurrent(event.target.value)} />
          </label>
          <label className="block space-y-1.5 text-sm">
            <span>{copy.newPasswordLabel}</span>
            <Input type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} maxLength={200} value={next} onChange={(event) => setNext(event.target.value)} />
          </label>
          <label className="block space-y-1.5 text-sm">
            <span>{copy.repeatPasswordLabel}</span>
            <Input type="password" autoComplete="new-password" required maxLength={200} value={repeat} onChange={(event) => setRepeat(event.target.value)} />
          </label>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={busy}>{copy.savePassword}</Button>
            <Button type="button" variant="ghost" size="sm" onClick={close}>{copy.emailChangeCancel}</Button>
          </div>
        </form>
      ) : null}
    </SettingRow>
  );
}
