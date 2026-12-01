/**
 * PROFIT SPLIT -- a second way to read the same money
 * ===================================================
 *
 * Safe to Pay (owner-pay.ts) sets money aside first and pays the owner from
 * what is left. This perspective answers a different question: once EVERY
 * business payment is made, how is what remains shared out?
 *
 *     Collected revenue
 *   - Business expenses            the same operating rows as the dashboard
 *   - Truck / debt payments
 *   + Driver pay already recorded  only when a DRIVER share is configured
 *   -------------------------------
 *   = PROFIT AFTER EVERY PAYMENT
 *   - Per-mile set-asides          e.g. truck maintenance $0.20 x total miles
 *   -------------------------------
 *   = PROFIT TO SPLIT
 *     x each share's percent       partners, funds (tax...), driver
 *
 * Per-mile set-asides (MILE_FUND) come off the top before any percentage,
 * priced on TOTAL miles (loaded + deadhead), because the truck wears on every
 * mile it runs. They are what should be put away whatever the month made, so
 * they are shown in full; when the profit cannot cover them, nothing is
 * shared and the gap is reported.
 *
 * Driver add-back: when the driver is paid a share of the profit, the pay the
 * ledger already records for drivers (e.g. 33% of gross) is the very thing
 * this perspective replaces. Subtracting it as an expense AND handing the
 * driver a share would pay the driver twice, so it is added back and shown
 * beside the share for comparison.
 *
 * A view only. It reads the same summary the dashboard reads, posts nothing,
 * and never changes Safe to Pay, reserves or settlements. Cash is the base,
 * as for Safe to Pay: booked but unpaid revenue is never shared out.
 *
 * Shares are allocated in whole cents by largest remainder, so the lines add
 * up to the distributed total exactly and an owner checking the sum finds it
 * ties.
 */

import { roundMoney } from "../calculations";
import type { CategoryTotal, ProfitSplitKind, ProfitSplitLine } from "../types";

export const PROFIT_SPLIT_MAX_LINES = 12;
/** A per-mile rate above this is a typo, not a set-aside. */
export const PROFIT_SPLIT_MAX_PER_MILE = 10;

export interface ProfitSplitShare extends ProfitSplitLine {
  amount: number;
}

export interface ProfitSplitSetAside extends ProfitSplitLine {
  perMile: number;
  miles: number;
  amount: number;
}

type ShareKind = Exclude<ProfitSplitKind, "MILE_FUND">;

export interface ProfitSplit {
  configured: boolean;
  collectedRevenue: number;
  /** Operating expenses as the dashboard shows them, driver pay included. */
  businessExpenses: number;
  debtService: number;
  /** Driver pay recorded as an expense in the window. */
  driverPayRecorded: number;
  /** Driver pay put back because a DRIVER share replaces it; else 0. */
  driverPayAddedBack: number;
  /** What is left after every business payment, before set-asides. */
  profitAfterPayments: number;
  totalMiles: number;
  setAsides: ProfitSplitSetAside[];
  setAsideTotal: number;
  /** After every payment and every set-aside. Negative is a shortfall. */
  profitToSplit: number;
  /** Cash still needed to cover the business and the set-asides. */
  shortfall: number;
  shares: ProfitSplitShare[];
  allocatedPct: number;
  unallocatedPct: number;
  /** Profit no share claims (shares add up to less than 100%). */
  unallocatedAmount: number;
  totalsByKind: Record<ShareKind, number>;
}

export interface ProfitSplitInput {
  collectedRevenue: number;
  operatingExpenses: number;
  debtService: number;
  cashAfterDebtService: number;
  /** Loaded + deadhead miles in the same window. */
  totalMiles: number;
  /** Operating category totals for the same window (for driver pay). */
  categories: Pick<CategoryTotal, "category" | "amount">[];
  lines: ProfitSplitLine[] | null | undefined;
}

export function calculateProfitSplit(input: ProfitSplitInput): ProfitSplit {
  const all = input.lines ?? [];
  const totalMiles = Math.max(input.totalMiles || 0, 0);
  const setAsides: ProfitSplitSetAside[] = all
    .filter((line) => line.kind === "MILE_FUND" && (line.perMile ?? 0) > 0)
    .map((line) => {
      const perMile = line.perMile ?? 0;
      return { ...line, perMile, miles: totalMiles, amount: roundMoney(perMile * totalMiles) };
    });
  const lines = all.filter((line) => line.kind !== "MILE_FUND" && line.pct > 0);

  const hasDriverShare = lines.some((line) => line.kind === "DRIVER");
  const driverPayRecorded = roundMoney(
    input.categories
      .filter((row) => row.category === "DRIVER_PAY")
      .reduce((total, row) => total + row.amount, 0),
  );
  const driverPayAddedBack = hasDriverShare ? driverPayRecorded : 0;
  const profitAfterPayments = roundMoney(input.cashAfterDebtService + driverPayAddedBack);
  const setAsideTotal = roundMoney(setAsides.reduce((total, line) => total + line.amount, 0));
  const profitToSplit = roundMoney(profitAfterPayments - setAsideTotal);
  const distributable = Math.max(profitToSplit, 0);

  const allocatedPct = roundMoney(lines.reduce((total, line) => total + line.pct, 0));
  const totalCents = Math.round(distributable * 100);
  const allocatedCents = Math.round((totalCents * Math.min(allocatedPct, 100)) / 100);
  const cents = allocateCents(allocatedCents, lines.map((line) => line.pct));

  const shares = lines.map((line, index) => ({ ...line, amount: cents[index] / 100 }));
  const totalsByKind: Record<ShareKind, number> = { PARTNER: 0, FUND: 0, DRIVER: 0 };
  for (const share of shares) {
    const kind = share.kind as ShareKind;
    totalsByKind[kind] = roundMoney(totalsByKind[kind] + share.amount);
  }

  return {
    configured: lines.length > 0 || setAsides.length > 0,
    collectedRevenue: roundMoney(input.collectedRevenue),
    businessExpenses: roundMoney(input.operatingExpenses),
    debtService: roundMoney(input.debtService),
    driverPayRecorded,
    driverPayAddedBack,
    profitAfterPayments,
    totalMiles,
    setAsides,
    setAsideTotal,
    profitToSplit,
    shortfall: profitToSplit < 0 ? roundMoney(-profitToSplit) : 0,
    shares,
    allocatedPct,
    unallocatedPct: roundMoney(Math.max(100 - allocatedPct, 0)),
    unallocatedAmount: (totalCents - allocatedCents) / 100,
    totalsByKind,
  };
}

/** Split `total` cents by weight so the parts sum to it exactly. */
function allocateCents(total: number, weights: number[]): number[] {
  const weightSum = weights.reduce((a, b) => a + b, 0);
  if (total <= 0 || weightSum <= 0) return weights.map(() => 0);
  const exact = weights.map((weight) => (total * weight) / weightSum);
  const parts = exact.map(Math.floor);
  let left = total - parts.reduce((a, b) => a + b, 0);
  const order = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const { index } of order) {
    if (left <= 0) break;
    parts[index] += 1;
    left -= 1;
  }
  return parts;
}

const KINDS: ProfitSplitKind[] = ["PARTNER", "FUND", "DRIVER", "MILE_FUND"];

/** Shares are stored as given; this is the single cleaner for any input. */
export function normalizeProfitSplit(lines: ProfitSplitLine[] | null | undefined): ProfitSplitLine[] {
  return (lines ?? [])
    .map((line): ProfitSplitLine => {
      const kind = KINDS.includes(line.kind) ? line.kind : "PARTNER";
      if (kind === "MILE_FUND") {
        const perMile = Math.round((Number(line.perMile) || 0) * 10_000) / 10_000;
        return { id: String(line.id), name: String(line.name ?? "").trim(), kind, pct: 0, perMile };
      }
      return { id: String(line.id), name: String(line.name ?? "").trim(), kind, pct: roundMoney(Number(line.pct) || 0) };
    })
    .filter((line) => line.name.length > 0)
    .slice(0, PROFIT_SPLIT_MAX_LINES);
}
