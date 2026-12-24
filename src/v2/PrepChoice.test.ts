import { it, expect } from "vitest";
import { suggestion } from "./PrepChoice";
import { sample } from "./sample";
const item = (id: string) => sample.items.find((i) => i.id === id)!;
it("suggests the explicit pork cut only, never unrelated catalogue neighbours", () => {
  expect(suggestion(sample, item("loin"))?.id).toBe("chops");
  for (const id of ["carrots", "cabbage", "wagyu", "bones", "noodles"])
    expect(suggestion(sample, item(id))).toBeUndefined();
  expect(
    suggestion(sample, { ...item("loin"), name: "Pork tenderloin" }),
  ).toBeUndefined();
});
it("recalls only confirmed output for this source and respects later repacks", () => {
  const state = structuredClone(sample);
  state.events = [
    { source: "loin", target: "chops", made: [{}] },
    { source: "carrots", target: "cabbage" },
  ];
  expect(suggestion(state, item("carrots"))).toBeUndefined();
  state.events.push({ source: "loin", target: "loin", made: [{}] });
  expect(suggestion(state, item("loin"))).toBeUndefined();
});
