import { it, expect } from "vitest";
import { recordPurchase, processStock } from "./domain";
import { market, sample } from "./sample";
import { pack, inspect, seedEmpty, countBatch, foundStock } from "./portable";
const s = recordPurchase(sample, market);
const empty = {
  ...sample,
  revision: 0,
  items: [],
  purchases: [],
  history: [],
  products: [],
  events: [],
  targets: [],
};
it("round trips processed batches and purchase provenance without trusting a changed file", async () => {
  const made = processStock(
    s,
    1,
    "wagyu",
    "wagyu-line",
    "wagyu",
    800,
    0,
    [250, 300, 250].map((quantity) => ({
      quantity,
      label: "Bag",
      location: "Freezer",
    })),
  );
  const f = JSON.parse(JSON.stringify(await pack(made)));
  const out = await seedEmpty(empty, f);
  expect(out.items).toEqual(f.state.items);
  expect(out.purchases).toEqual(f.state.purchases);
  expect(out.events).toEqual(f.state.events);
  await expect(seedEmpty(out, f)).rejects.toThrow();
  const b = out.items.find((i) => i.id === "wagyu")!.batches.at(-1)!;
  const counted = countBatch(out, "wagyu", b.id, 0, 1);
  expect(() => countBatch(counted, "wagyu", b.id, 3, 1)).toThrow();
  f.state.items[0].name = "altered";
  await expect(inspect(f)).rejects.toThrow();
  f.state.items.push(f.state.items[0]);
  await expect(inspect(await pack(f.state))).rejects.toThrow();
});
it("rejects malformed, secret-bearing and negative data even with fresh checksums", async () => {
  for (const extra of [
    { quantity: -1 },
    { legacy: { password: "demo" } },
    { location: 4 },
  ]) {
    const state = structuredClone(s);
    Object.assign(state.items.find((i) => i.batches.length)!.batches[0], extra);
    await expect(inspect(await pack(state))).rejects.toThrow();
  }
});
it("records an extra physical batch without changing unknowns, zeroes or purchase history", async () => {
  const before = structuredClone(s),
    i = before.items.find((i) => i.batches.length)!;
  const b = i.batches[0];
  b.quantity = null;
  i.batches.push({
    ...b,
    id: "listed-zero",
    quantity: 0,
    location: "Unassigned",
  });
  const input = {
    item: i.id,
    unit: i.unit,
    location: "Shelf",
    label: "Spare",
    quantity: 3,
    retail: { brand: "Example", size: 120, unit: "g" },
    expires: "2029-03-01",
  };
  const out = foundStock(before, before.revision, input);
  expect(out.purchases).toEqual(before.purchases);
  const rows = out.items.find((x) => x.id === i.id)!.batches;
  expect(rows.slice(0, -1)).toEqual(i.batches);
  expect(rows.at(-1)).toMatchObject({
    quantity: 3,
    location: "Shelf",
    retail: input.retail,
    expires: input.expires,
  });
  expect(rows.at(-1)?.cost).toBeUndefined();
  expect(rows.at(-1)?.purchaseId).toBeUndefined();
  await inspect(await pack(out));
  expect(() => foundStock(out, before.revision, input)).toThrow();
  for (const bad of [
    { quantity: 0 },
    { unit: "invalid" },
    { item: "absent" },
    { cost: 2 },
    { expires: "bad" },
    { location: " " },
  ])
    expect(() =>
      foundStock(before, before.revision, { ...input, ...bad }),
    ).toThrow();
});
