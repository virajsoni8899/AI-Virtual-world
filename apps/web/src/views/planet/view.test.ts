import { expect, it } from "vitest";
import { MAX_ALT, viewFromUrl } from "./PlanetCamera";
import { latLonToUnit } from "./sphere";

it("opens at the spot named in the address, and ignores nonsense", () => {
  expect(viewFromUrl("?view=18,24,500")).toEqual({ dir: latLonToUnit(18, 24), alt: 500 });
  expect(viewFromUrl("?view=0,0,999999")?.alt).toBe(MAX_ALT);
  for (const bad of ["", "?view=", "?view=1,2", "?view=a,b,c"]) expect(viewFromUrl(bad)).toBeNull();
});
