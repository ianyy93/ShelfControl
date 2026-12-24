import { expect, it } from "vitest";
import { readStock } from "./privateStock";
const parse = (...items: unknown[]) =>
  readStock(JSON.stringify({ format: "shelfcontrol-stock-v1", items }));
const crop = {
  name: "Fixture squash",
  category: "vegetables",
  inventoryQuantity: 2,
  inventoryEntries: [
    {
      quantity: 2,
      amount: 500,
      unit: "g",
      location: "Test fridge",
      expiryDate: "2099-10-02",
    },
  ],
};
it("keeps only supported nested stock values and remaps identifiers", () => {
  const [r] = parse({
    ...crop,
    notes: "omit",

    listId: "omit",
    id: "omit",
    shoppingQuantity: 9,
    inventoryEntries: [
      { ...crop.inventoryEntries[0], id: "omit", metadata: "omit" },
    ],
    priceHistory: [{ price: 2.5, store: "Fixture", hidden: "omit" }],
    activityHistory: [{ type: "added", quantity: 1, note: "omit" }],
  });
  expect(JSON.stringify(r)).not.toContain("omit");
  expect(r.item).toMatchObject({
    shopping: 0,
    unit: "g",
    batches: [
      { quantity: 1000, expires: "2099-10-02", location: "Test fridge" },
    ],
    legacy: {
      priceHistory: [{ price: 2.5 }],
      activityHistory: [{ type: "added" }],
    },
  });
});
it("rejects malformed or mixed input and duplicate source IDs", () => {
  for (const items of [
    [
      { ...crop, listId: "a" },
      { ...crop, listId: "b" },
    ],
    [crop, { ...crop, listId: "a" }],
    [
      { ...crop, id: "x" },
      { ...crop, id: "x" },
    ],
    [{ ...crop, inventoryEntries: [{ quantity: {} }] }],
    [],
    [{ name: "missing" }],
  ])
    expect(() => parse(...items)).toThrow();
});
it("quarantines unsupported or ambiguous measurements and conflicting totals", () => {
  for (const change of [
    { amount: undefined },
    { unit: "scoop" },
    { unit: "" },
    { quantity: 4 },
    { expiryDate: "2099-02-31" },
  ]) {
    const original = { ...crop.inventoryEntries[0], ...change };
    const [r] = parse({
      ...crop,
      category: "Pantry",
      inventoryEntries: [original],
    });
    expect(r.item.category).toBe("Other");
    expect(r.item.batches[0].quantity).toBeNull();
    expect(r.issues.length).toBeGreaterThan(1);
    expect(r.item.legacy).toMatchObject({
      inventoryEntries: [JSON.parse(JSON.stringify(original))],
    });
  }
  const [r] = parse({ ...crop, name: "Pork chops" });
  expect(r.item.batches[0].quantity).toBeNull();
});

it("accepts a large anonymous v1 snapshot with ISO timestamps, rejecting account metadata and unknown versions", () => {
  const timestamp = "2026-01-01T10:00:00Z";
  const items = Array.from({ length: 205 }, (_, n) => ({
    ...crop,
    id: "fixture-" + n,
    name: "Fixture " + n,
    createdAt: timestamp,
    updatedAt: timestamp,
    inventoryEntries: Array.from({ length: n < 6 ? 2 : 1 }, () => ({
      ...crop.inventoryEntries[0],
      quantity: n < 6 ? 1 : 2,
    })),
    priceHistory: Array.from({ length: n < 23 ? 2 : 1 }, () => ({
      price: 1.25,
    })),
    activityHistory: n < 69 ? [{ type: "added", quantity: 1 }] : [],
  }));
  const envelope = {
    format: "shelfcontrol-legacy-inventory",
    version: 1,
    items,
  };
  const result = readStock(JSON.stringify(envelope));
  expect(result.length).toBe(205);
  expect(result.flatMap((r) => r.item.batches)).toHaveLength(211);
  expect(result.reduce((n, r) => n + r.prices, 0)).toBe(228);
  expect(result.reduce((n, r) => n + r.activity, 0)).toBe(69);
  expect(result[0].item.legacy).toMatchObject({
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  expect(() =>
    readStock(JSON.stringify({ ...envelope, version: 2 })),
  ).toThrow();
  expect(() => parse({ ...crop, creatorId: "omit" })).toThrow();
});
