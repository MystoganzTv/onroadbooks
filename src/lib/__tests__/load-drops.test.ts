import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { loadDays } from "../finance/load-days";
import { chainDrops, loadRoute, normalizeExtraLegs } from "../load-details";
import { tripDays } from "../worked-days";
import { buildSeedDataset } from "../seed/seed-data";
import type { Load, LoadLeg } from "../types";

const base = buildSeedDataset().loads[0];

// One pickup in Richmond (Mon 2), delivered in Baltimore (Tue 3), then Philadelphia (Tue 3), then Newark (Wed 4).
function multiDrop(): Load {
  const first = { date: "2026-11-02", deliveryDate: "2026-11-03", destinationCity: "Baltimore", destinationState: "MD" };
  const drops: LoadLeg[] = [
    { kind: "DROP", pickupDate: "", deliveryDate: "2026-11-03", originCity: "", originState: "", destinationCity: "Philadelphia", destinationState: "PA", miles: 100 },
    { kind: "DROP", pickupDate: "", deliveryDate: "2026-11-04", originCity: "", originState: "", destinationCity: "Newark", destinationState: "NJ", miles: 90 },
  ];
  return {
    ...base, ...first, id: "m", originCity: "Richmond", originState: "VA", loadedMiles: 340, deadheadMiles: 0,
    extraLegs: chainDrops(first, drops),
  };
}

describe("one pickup, several deliveries", () => {
  it("each drop leaves from the stop before it, on that stop's delivery day", () => {
    const [a, b] = multiDrop().extraLegs!;
    assert.deepEqual([a.originCity, a.originState, a.pickupDate], ["Baltimore", "MD", "2026-11-03"]);
    assert.deepEqual([b.originCity, b.originState, b.pickupDate], ["Philadelphia", "PA", "2026-11-03"]);
  });

  it("reads as one chain of stops", () => {
    assert.equal(loadRoute(multiDrop()), "Richmond, VA → Baltimore, MD → Philadelphia, PA → Newark, NJ");
  });

  it("stop days are deliveries, never a pickup or a handoff", () => {
    const days = loadDays(multiDrop());
    assert.equal(days.busyDays, 3);
    assert.equal(days.idleDays, 0);
    assert.deepEqual(days.days.map((day) => day.kind), ["PICKUP", "DELIVERY", "DELIVERY"]);
    assert.deepEqual(tripDays(multiDrop()), ["2026-11-02", "2026-11-03", "2026-11-04"]);
  });

  it("a normal leg after drops keeps its own pickup", () => {
    const first = { date: "2026-11-02", deliveryDate: "2026-11-03", destinationCity: "Baltimore", destinationState: "MD" };
    const back: LoadLeg = { pickupDate: "2026-11-05", deliveryDate: "2026-11-06", originCity: "Newark", originState: "NJ", destinationCity: "Richmond", destinationState: "VA", miles: 330 };
    const legs = chainDrops(first, [back]);
    assert.equal(legs[0].pickupDate, "2026-11-05");
    assert.equal(legs[0].originCity, "Newark");
  });

  it("keeps the drop mark when stored and read back, and nothing else unknown", () => {
    const [leg] = normalizeExtraLegs([{ ...multiDrop().extraLegs![0], junk: 1 }]);
    assert.equal(leg.kind, "DROP");
    assert.equal("junk" in leg, false);
    assert.equal(normalizeExtraLegs([{ ...leg, kind: "OTHER" }])[0].kind, undefined);
  });
});

describe("miles on a multi-stop load", () => {
  it("accepts a total with no miles on the extra legs, and no deadhead", async () => {
    const { loadSchema } = await import("../schemas");
    const load = multiDrop();
    const legs = load.extraLegs!.map((leg) => ({ ...leg, miles: 0 }));
    const parsed = loadSchema.safeParse({ ...load, deadheadMiles: 0, extraLegs: legs });
    assert.equal(parsed.success, true, parsed.success ? "" : JSON.stringify(parsed.error.issues));
  });
});
