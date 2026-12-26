import { it, expect } from "vitest";
import { recordPurchase, processStock } from "./domain";
import { market, sample } from "./sample";
import { pack, inspect, seedEmpty, countBatch } from "./portable";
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
