import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isKnownRegion, searchLocations } from "../locations";

describe("load locations", () => {
  it("accepts every real state code, including DC, whatever the city", async () => {
    for (const code of ["DC", "PA", "NY", "GA", "ON", "pa", " va "]) {
      assert.equal(await isKnownRegion(code), true, code);
    }
  });

  it("rejects a made-up state code", async () => {
    for (const code of ["ZZ", "XX", ""]) {
      assert.equal(await isKnownRegion(code), false, code);
    }
  });

  it("returns distinct suggestions for repeated city names", async () => {
    const results = await searchLocations("Baltimore", "FL");
    const states = results
      .filter((location) => location.city === "Baltimore")
      .map((location) => location.state)
      .sort();

    assert.deepEqual(states, ["MD", "OH"]);
  });

  it("suggests the DC entry when typing Washington with DC", async () => {
    const results = await searchLocations("Washington", "DC");
    assert.ok(results.some((location) => location.state === "DC"));
  });
});
