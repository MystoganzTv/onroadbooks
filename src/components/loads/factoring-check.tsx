"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Circle, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { useLanguage } from "@/components/shell/language-provider";
import { setFactoringPaidAction } from "@/lib/actions/loads";
import { interpolate } from "@/lib/i18n/dictionaries";
import { localizedClientError } from "@/lib/i18n/errors";
import { formatLocaleDate } from "@/lib/i18n-format";
import { todayISO } from "@/lib/periods";
import { cn } from "@/lib/utils";

/**
 * One click: empty -> paid by factoring (today, on the browser's calendar);
 * another click undoes it. A record only -- no figure changes. Loads without a
 * factoring fee show a dash, unless one was already marked.
 */
export function FactoringCheck({
  loadId,
  paidDate,
  usesFactoring,
}: {
  loadId: string;
  paidDate: string | null;
  usesFactoring: boolean;
}) {
  const { dictionary, locale } = useLanguage();
  const copy = dictionary.loads;
  const router = useRouter();
  const [paid, setPaid] = React.useState(paidDate);
  const [pending, startTransition] = React.useTransition();

  React.useEffect(() => setPaid(paidDate), [paidDate]);

  if (!usesFactoring && !paid) {
    return <span className="text-muted-foreground/60" title={copy.noFactoring}>—</span>;
  }

  function toggle(event: React.MouseEvent) {
    // The row itself opens the load.
    event.stopPropagation();
    const previous = paid;
    const next = previous ? null : todayISO();
    setPaid(next);
    startTransition(async () => {
      const result = await setFactoringPaidAction(loadId, next);
      if (result.ok) {
        router.refresh();
      } else {
        setPaid(previous);
        toast.error(localizedClientError(result.error));
      }
    });
  }

  const label = paid
    ? interpolate(copy.factoringPaidOn, { date: formatLocaleDate(paid, locale, "short") })
    : copy.markFactoringPaid;
  const Icon = pending ? Loader2 : paid ? CheckCircle2 : Circle;

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={Boolean(paid)}
      aria-label={label}
      title={label}
      onClick={toggle}
      disabled={pending}
      className={cn(
        "inline-flex size-9 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70",
        paid ? "text-pos hover:bg-pos/10" : "text-muted-foreground/60 hover:bg-accent hover:text-foreground",
      )}
    >
      <Icon className={cn("size-5", pending && "animate-spin")} aria-hidden />
    </button>
  );
}
