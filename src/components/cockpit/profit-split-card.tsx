import { Users } from "lucide-react";

import { formatMoney, formatPercent } from "@/lib/formatters";
import type { ProfitSplit } from "@/lib/finance/profit-split";
import { interpolate, type WebDictionary } from "@/lib/i18n/dictionaries";
import type { ProfitSplitLine } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ProfitSplitEditor } from "./profit-split-editor";

/**
 * The profit-split perspective. Every figure comes from calculateProfitSplit;
 * this card only lays them out.
 */
export function ProfitSplitCard({
  split,
  lines,
  periodLabel,
  canEdit,
  copy,
  className,
}: {
  split: ProfitSplit;
  lines: ProfitSplitLine[];
  periodLabel: string;
  canEdit: boolean;
  copy: WebDictionary["profitSplit"];
  className?: string;
}) {
  const editor = canEdit ? <ProfitSplitEditor initialLines={lines} configured={split.configured} /> : null;

  return (
    <section className={cn("overflow-hidden rounded-xl border border-border bg-card", className)}>
      <header className="flex items-start gap-3 border-b border-border px-4 py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-info/25 bg-info-soft text-info">
          <Users className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold">{copy.title}</h3>
          <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">{copy.description} · {periodLabel}</p>
        </div>
        {editor}
      </header>

      <div className="grid lg:grid-cols-2">
        <dl className="border-b border-border lg:border-b-0 lg:border-r">
          <Row label={copy.collected} value={formatMoney(split.collectedRevenue)} />
          <Row label={copy.businessExpenses} value={`-${formatMoney(split.businessExpenses)}`} tone="neg" />
          <Row label={copy.debtPayments} value={`-${formatMoney(split.debtService)}`} tone="neg" />
          {split.driverPayAddedBack > 0 ? (
            <Row label={copy.driverAddBack} value={`+${formatMoney(split.driverPayAddedBack)}`} />
          ) : null}
          <div className={cn("border-t-2 px-4 py-4", split.profitToSplit > 0 ? "border-pos/40 bg-pos-soft/40" : "border-info/35 bg-info-soft/30")}>
            <div className="flex items-end justify-between gap-3">
              <dt className="text-2xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">{copy.profitToSplit}</dt>
              <dd className={cn("text-3xl font-semibold tracking-tight tnum", split.profitToSplit > 0 ? "text-pos" : split.profitToSplit < 0 ? "text-neg" : "text-info")}>
                {formatMoney(split.profitToSplit)}
              </dd>
            </div>
            {split.shortfall > 0 ? (
              <p className="mt-2 text-xs text-neg">{interpolate(copy.shortfall, { amount: formatMoney(split.shortfall) })}</p>
            ) : null}
          </div>
        </dl>

        <div>
          {!split.configured ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-4 py-8 text-center">
              <p className="text-sm text-muted-foreground">{copy.notConfigured}</p>
            </div>
          ) : (
            <ul>
              {split.shares.map((share) => (
                <li key={share.id} className="border-t border-border px-4 py-3 first:border-t-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{share.name}</span>
                      <span className="text-2xs text-muted-foreground">
                        {copy[`kind${share.kind}`]} · {sharePct(share.pct)}
                      </span>
                    </span>
                    <span className="text-lg font-semibold tracking-tight tnum">{formatMoney(share.amount)}</span>
                  </div>
                  {share.kind === "DRIVER" && split.driverPayRecorded > 0 ? (
                    <p className="mt-1 text-2xs text-muted-foreground tnum">
                      {interpolate(copy.driverRecorded, { amount: formatMoney(split.driverPayRecorded) })}
                    </p>
                  ) : null}
                </li>
              ))}
              {split.unallocatedPct > 0 ? (
                <li className="border-t border-border px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3 text-muted-foreground">
                    <span className="text-sm">{interpolate(copy.unallocated, { percent: sharePct(split.unallocatedPct) })}</span>
                    <span className="text-sm font-semibold tnum">{formatMoney(split.unallocatedAmount)}</span>
                  </div>
                </li>
              ) : null}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: "neg" }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-t border-border px-4 py-3 first:border-t-0">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={cn("text-base font-semibold tracking-tight tnum", tone === "neg" ? "text-neg" : "text-foreground")}>{value}</dd>
    </div>
  );
}

/** 60 reads "60%", 33.33 reads "33.33%". */
function sharePct(value: number) {
  return formatPercent(value, Number.isInteger(value) ? 0 : 2);
}
