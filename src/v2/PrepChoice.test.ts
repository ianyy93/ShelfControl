import { it, expect } from "vitest";
import { suggestion } from "./PrepChoice";
import { sample } from "./sample";
const item = (id: string) => sample.items.find((i) => i.id === id)!;
it("suggests only a configured item shortcut, independent of names", () => {
  expect(suggestion(sample, item("loin"))?.id).toBe("chops");
  for (const id of ["carrots", "cabbage", "wagyu", "bones", "noodles"])
    expect(suggestion(sample, item(id))).toBeUndefined();
  expect(
    suggestion(
      {
        ...sample,
        items: sample.items.map((i) => ({ ...i, prep: undefined })),
      },
      item("loin"),
    ),
  ).toBeUndefined();
});
it("recalls only confirmed output for this source and respects later repacks", () => {
  const state = structuredClone(sample);
  state.items.find((i) => i.id === "loin")!.prep = undefined;
  state.events = [
    { source: "loin", target: "chops", made: [{}] },
    { source: "carrots", target: "cabbage" },
  ];
  expect(suggestion(state, item("carrots"))).toBeUndefined();
  state.events.push({ source: "loin", target: "loin", made: [{}] });
  expect(suggestion(state, item("loin"))?.id).toBe("loin");
});
