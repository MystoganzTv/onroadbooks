"use client";

import { LogOut, Mail, ShieldCheck, UserRound } from "lucide-react";

import type { AppLocale } from "@/lib/i18n";
import { getWebDictionary } from "@/lib/i18n/dictionaries";
import type { MemberRole } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmailChange, type EmailChangeNotice } from "@/components/settings/email-change";
import { PasswordChange } from "@/components/settings/password-change";
import { SettingRow } from "@/components/settings/setting-row";

export function ProfileSettings({
  name,
  email,
  role,
  locale,
  signInMethods = { password: false, google: false },
  emailNotice = null,
}: {
  name: string | null;
  email: string;
  role: MemberRole;
  locale: AppLocale;
  signInMethods?: { password: boolean; google: boolean };
  emailNotice?: EmailChangeNotice | null;
}) {
  const dictionary = getWebDictionary(locale);
  const copy = dictionary.settings;
  const roleLabels: Record<MemberRole, string> = {
    OWNER: dictionary.team.owner,
    ADMIN: dictionary.team.admin,
    BOOKKEEPER: dictionary.team.bookkeeper,
    DISPATCHER: dictionary.team.dispatcher,
    VIEWER: dictionary.team.viewer,
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <UserRound className="size-4 text-primary" />
          <CardTitle>{copy.profileTitle}</CardTitle>
        </div>
        <span className="text-2xs text-muted-foreground">
          {copy.profileIdentity}
        </span>
      </CardHeader>
      <CardContent className="space-y-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <ProfileValue
            icon={UserRound}
            label={copy.name}
            value={name || copy.noName}
          />
          <ProfileValue icon={Mail} label={copy.email} value={email} />
          <ProfileValue
            icon={ShieldCheck}
            label={copy.role}
            value={roleLabels[role]}
          />
        </div>
        <div className="divide-y divide-border border-t border-border pt-4">
          <EmailChange email={email} methods={signInMethods} notice={emailNotice} locale={locale} />
          {signInMethods.password ? <PasswordChange locale={locale} /> : null}
          <SettingRow
            title={copy.deviceSessionTitle}
            description={copy.deviceSessionDescription}
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  await fetch("/api/auth/logout", { method: "POST" });
                  window.location.href = "/login";
                }}
              >
                <LogOut />
                {copy.signOut}
              </Button>
            }
          />
        </div>
      </CardContent>
    </Card>
  );
}

function ProfileValue({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof UserRound;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-md border border-border bg-surface-sunken p-3">
      <p className="flex items-center gap-1.5 text-2xs uppercase tracking-wider text-muted-foreground">
        <Icon className="size-3.5" />
        {label}
      </p>
      <p className="mt-1.5 break-words text-sm font-medium text-foreground">{value}</p>
    </div>
  );
}
