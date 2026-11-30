import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { calculateProfitSplit, normalizeProfitSplit } from "../finance/profit-split";
import type { ProfitSplitLine } from "../types";

const base = {
  collectedRevenue: 10_000,
  operatingExpenses: 5_000,
  debtService: 1_000,
  cashAfterDebtService: 4_000,
  categories: [
    { category: "FUEL" as const, amount: 1_700 },
    { category: "DRIVER_PAY" as const, amount: 3_300 },
  ],
};

const line = (id: string, kind: ProfitSplitLine["kind"], pct: number): ProfitSplitLine => ({ id, name: id, kind, pct });

describe("profit split", () => {
  it("is unconfigured with no shares and shares nothing", () => {
    const split = calculateProfitSplit({ ...base, lines: [] });
    assert.equal(split.configured, false);
    assert.equal(split.profitToSplit, 4_000);
    assert.equal(split.unallocatedAmount, 4_000);
  });

  it("splits what is left after every business payment between partners", () => {
    const split = calculateProfitSplit({ ...base, lines: [line("Enrique", "PARTNER", 60), line("Socio", "PARTNER", 40)] });
    assert.deepEqual(split.shares.map((s) => s.amount), [2_400, 1_600]);
    assert.equal(split.driverPayAddedBack, 0);
    assert.equal(split.unallocatedAmount, 0);
    assert.equal(split.totalsByKind.PARTNER, 4_000);
  });

  it("adds recorded driver pay back when the driver takes a share, so the driver is not paid twice", () => {
    const split = calculateProfitSplit({ ...base, lines: [line("Owner", "PARTNER", 70), line("Driver", "DRIVER", 30)] });
    assert.equal(split.driverPayRecorded, 3_300);
    assert.equal(split.driverPayAddedBack, 3_300);
    assert.equal(split.profitToSplit, 7_300);
    assert.deepEqual(split.shares.map((s) => s.amount), [5_110, 2_190]);
  });

  it("leaves the rest unallocated when shares add up to less than 100%", () => {
    const split = calculateProfitSplit({ ...base, lines: [line("Tax", "FUND", 25), line("Truck", "FUND", 15)] });
    assert.deepEqual(split.shares.map((s) => s.amount), [1_000, 600]);
    assert.equal(split.unallocatedPct, 60);
    assert.equal(split.unallocatedAmount, 2_400);
  });

  it("allocates whole cents that add up exactly", () => {
    const split = calculateProfitSplit({
      ...base,
      cashAfterDebtService: 100,
      lines: [line("a", "PARTNER", 33.33), line("b", "PARTNER", 33.33), line("c", "PARTNER", 33.34)],
    });
    const total = split.shares.reduce((t, s) => t + Math.round(s.amount * 100), 0);
    assert.equal(total, 10_000);
  });

  it("shares nothing from a loss and reports the shortfall", () => {
    const split = calculateProfitSplit({ ...base, cashAfterDebtService: -850.5, lines: [line("Owner", "PARTNER", 100)] });
    assert.equal(split.shortfall, 850.5);
    assert.equal(split.shares[0].amount, 0);
    assert.equal(split.unallocatedAmount, 0);
  });

  it("normalizes input: trims names, drops blanks, caps the list", () => {
    const lines = normalizeProfitSplit([
      { id: "1", name: "  Enrique ", kind: "PARTNER", pct: 50.004 },
      { id: "2", name: "   ", kind: "FUND", pct: 10 },
      { id: "3", name: "Bad kind", kind: "X" as never, pct: 5 },
    ]);
    assert.deepEqual(lines, [
      { id: "1", name: "Enrique", kind: "PARTNER", pct: 50 },
      { id: "3", name: "Bad kind", kind: "PARTNER", pct: 5 },
    ]);
  });
});
