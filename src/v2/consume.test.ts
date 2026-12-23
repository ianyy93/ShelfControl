import { expect, it } from "vitest";
import { sample } from "./sample";
import {
  changeBatch,
  consumeSelected,
  ordered,
  shortcut,
  upgradeSample,
  migrateLegacy,
  suggestAction,
  validateAction,
} from "./domain";
const chops = sample.items.find((i) => i.id === "chops")!;
it("binds the shortcut to the displayed batch and rejects stale changes", () => {
  const chosen = chops.batches[1];
  const run = consumeSelected(chops, chosen);
  const next = run(sample);
  expect(next.items.find((i) => i.id === chops.id)!.batches).toEqual([
    chops.batches[0],
  ]);
  expect(() => run(next)).toThrow();
  expect(() =>
    run(
      changeBatch(sample, chops.id, chosen.id, {
        kind: "consume",
        quantity: 1,
      }),
    ),
  ).toThrow();
  expect(() =>
    run(
      changeBatch(sample, chops.id, chosen.id, {
        kind: "move",
        location: "Fridge",
      }),
    ),
  ).toThrow();
  expect(next.events?.at(-1)).toMatchObject({
    batchId: chosen.id,
    op: { quantity: 5 },
  });
});
it("uses category and unit, never a product name or package multiplier", () => {
  expect(suggestAction("Meat & Seafood", "portion")).toBe(1);
  expect(suggestAction("Meat & Seafood", "g")).toBe("whole");
  expect(suggestAction("Noodles & Dry Staples", "g")).toBe("manual");
  expect(suggestAction("Other", "packs")).toBe(1);
  expect(() => validateAction(0.5, "pack")).toThrow();
  const b = chops.batches[0];
  for (const patch of [
    { pending: "x" },
    { quantity: null },
    { prepared: false },
    { expires: "2000-01-01" },
  ])
    expect(shortcut(chops, { ...b, ...patch })).toBeUndefined();
  expect(shortcut({ ...chops, consume: 6 }, b)).toBeUndefined();
});
it("retains legacy values without assuming loose stock is a pack", () => {
  const old = structuredClone(sample);
  const i = old.items.find((i) => i.id === "chops")!;
  delete i.batches[0].prepared;
  const n = upgradeSample(old),
    updated = n.items.find((x) => x.id === i.id)!;
  expect(updated.batches).toEqual(i.batches);
  expect(shortcut(updated, updated.batches[0])).toBeUndefined();
  expect(upgradeSample(n)).toEqual(n);
  const migrated = migrateLegacy({
    name: "Cutlets",
    category: "Meat & Seafood",
    inventoryEntries: [{ quantity: 2, unit: "pcs" }],
  });
  expect(migrated.consume).toBe("manual");
  expect(migrated.batches[0].quantity).toBeNull();
});
it("orders dated stock first and fridge before freezer for ties", () => {
  const b = chops.batches[0];
  const batches = [
    b,
    { ...b, id: "fridge", location: "Fridge" },
    { ...b, id: "soon", expires: "2099-01-01" },
  ];
  expect(ordered({ ...chops, batches }).map((x) => x.id)).toEqual([
    "soon",
    "fridge",
    b.id,
  ]);
});
