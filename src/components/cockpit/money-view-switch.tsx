import Link from "next/link";

import { cn } from "@/lib/utils";
import type { SearchParams } from "@/lib/period-params";
import type { WebDictionary } from "@/lib/i18n/dictionaries";

export type MoneyView = "current" | "split";

/** Reads `?money=split`; anything else is the current view, which stays the default. */
export function moneyViewFromSearchParams(params: SearchParams): MoneyView {
  return params.money === "split" ? "split" : "current";
}

/** Two links, so the period and truck in the URL carry over and the page stays server-rendered. */
export function MoneyViewSwitch({
  params,
  active,
  copy,
}: {
  params: SearchParams;
  active: MoneyView;
  copy: WebDictionary["profitSplit"];
}) {
  const query = (view: MoneyView) => {
    const next: Record<string, string> = {};
    for (const [key, value] of Object.entries(params)) {
      if (key === "money" || value === undefined) continue;
      next[key] = Array.isArray(value) ? value[0] ?? "" : value;
    }
    if (view === "split") next.money = "split";
    return next;
  };
  return (
    <div role="group" aria-label={copy.viewLabel} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-card p-1">
      {(["current", "split"] as const).map((view) => (
        <Link
          key={view}
          href={{ pathname: "/dashboard", query: query(view) }}
          scroll={false}
          aria-current={active === view ? "page" : undefined}
          className={cn(
            "rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-ring",
            active === view ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
          )}
        >
          {view === "current" ? copy.current : copy.split}
        </Link>
      ))}
    </div>
  );
}
