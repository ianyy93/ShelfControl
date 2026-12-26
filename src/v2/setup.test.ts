import { inventoryRows } from "./browse";
import { expect, it } from "vitest";
import { changeBatch, stock, recordPurchase, type State } from "./domain";
import { sample } from "./sample";
import { readStock } from "./privateStock";
import {
  setupPreview,
  applySetup,
  applyReview,
  reviewRows,
  type SetupFile,
} from "./reconcile";

function fixture() {
  const items = readStock(
    JSON.stringify({
      format: "shelfcontrol-stock-v1",
      items: [
        {
          name: "Test tins",
          category: "pantry",
          inventoryQuantity: 6,
          inventoryEntries: [
            {
              quantity: 2,
              unit: "g",
              amount: 120,
              label: "A",
              expiryDate: "2001-01-01",
            },
            { quantity: 4, unit: "g", amount: 320, label: "B" },
          ],
          priceHistory: [{ quantity: 2, price: 3 }],
          activityHistory: [{ quantity: 6, type: "add" }],
        },
        {
          name: "Test opened",
          inventoryQuantity: 1,
          inventoryEntries: [
            { quantity: 1, unit: "g", amount: 250, isOpened: true },
          ],
        },
        { name: "Test missing", inventoryQuantity: 0 },
        {
          name: "Test direct weight",
          inventoryQuantity: 2,
          inventoryEntries: [{ quantity: 2, unit: "kg" }],
        },
      ],
    }),
  ).map((r) => r.item);
  const s: State = { ...sample, items, revision: 0 };
  const file: SetupFile = {
    format: "shelfcontrol-setup",
    version: 1,
    asOf: "2026-01-01",
    changes: reviewRows(s).map((r) => ({
      source: r.source,
      unit: "pcs",
      category: "Canned & Preserved Foods",
      packageLabel: "can",
      rules: r.item.batches.map(() => "count"),
    })),
  };
  return { s, file };
}
it("sets up recorded stock once, preserves evidence and supports purchases and consumption", () => {
  const { s, file } = fixture();
  const out = applySetup(s, 0, file);
  expect(out.items.map((i) => i.legacy)).toEqual(s.items.map((i) => i.legacy));
  const [i, opened, empty, weight] = out.items;
  expect(stock(i).quantity).toBe(6);
  expect(stock(i, file.asOf).quantity).toBe(4);
  expect(i.batches.map((b) => b.retail?.size)).toEqual([120, 320]);
  expect(i.batches.map((b) => b.id)).toEqual(
    s.items[0].batches.map((b) => b.id),
  );
  expect(empty.batches).toEqual([]);
  expect(empty.unit).toBe("pcs");
  expect(weight.batches[0].quantity).toBeNull();
  expect(opened.batches[0].quantity).toBeNull();
  const counted = changeBatch(out, opened.id, opened.batches[0].id, {
    kind: "resolve",
    unit: "pcs",
    quantity: 0,
  });
  expect(counted.items[1].batches[0].quantity).toBe(0);
  expect(
    inventoryRows(counted, {
      group: "category",
      sort: "name",
      filter: "all",
      day: file.asOf,
    }).some((r) => r.item.id === opened.id),
  ).toBe(false);
  const used = changeBatch(counted, i.id, i.batches[1].id, {
    kind: "consume",
    quantity: 1,
  });
  const bought = recordPurchase(used, {
    id: "setup-test",
    store: "Demo",
    date: file.asOf,
    source: "manual",
    lines: [
      {
        itemId: i.id,
        id: "line",
        tags: [],
        location: "Shelf",
        label: "",
        category: i.category,
        name: i.name,
        purchased: 2,
        purchaseUnit: "pcs",
        inventoryUnit: "pcs",
        inventoryQuantity: 2,
      },
    ],
  });
  expect(stock(bought.items[0]).quantity).toBe(7);
  expect(setupPreview(bought, file).changes).toHaveLength(0);
  expect(() => applySetup(out, 1, file)).toThrow();
  expect(() => applySetup(s, 1, file)).toThrow();
});
it("skips mismatched source, edited empty rows and earlier partial review", () => {
  const { s, file } = fixture();
  const partial = applyReview(s, 0, [
    {
      id: s.items[0].id,
      unit: "g",
      category: s.items[0].category,
      amounts: [240, null],
      selected: [true, false],
    },
  ]);
  partial.items[2].notes = "Edited";
  file.changes[1].source = {
    ...file.changes[1].source,
    priceHistory: [{ price: 2 }],
  };
  const result = setupPreview(partial, file);
  expect(result.skipped).toBe(3);
  expect(applySetup(partial, partial.revision, file).items.slice(0, 3)).toEqual(
    partial.items.slice(0, 3),
  );
  expect(() =>
    setupPreview(s, { ...file, changes: [...file.changes, ...file.changes] }),
  ).toThrow();
});

it("distinguishes a printed pack factor, direct weights, explicit contents and unknown packs", () => {
  const items = readStock(
    JSON.stringify({
      format: "shelfcontrol-stock-v1",
      items: [
        "Mock 7-pack",
        "Mock assorted packs",
        "Mock measured",
        "Mock contents",
        "Mock unknown",
      ].map((name, j) => ({
        name,
        inventoryQuantity: 2,
        inventoryEntries: [
          {
            quantity: 2,
            unit: j === 2 ? "kg" : "pcs",
            amount: j === 3 ? 6 : undefined,
          },
        ],
      })),
    }),
  ).map((x) => x.item);
  const s = { ...sample, items, revision: 0 };
  const file: SetupFile = {
    format: "shelfcontrol-setup",
    version: 1,
    asOf: "2026-01-01",
    changes: reviewRows(s).map((row, j) => ({
      source: row.source,
      category: "Other",
      unit: j === 2 ? "g" : "pcs",
      rules: [
        (
          [
            "printedPack",
            "printedPack",
            "measured",
            "contents",
            "unknown",
          ] as const
        )[j],
      ],
    })),
  };
  const result = applySetup(s, 0, file);
  expect(result.items.map((i) => i.batches[0].quantity)).toEqual([
    14,
    null,
    2000,
    12,
    null,
  ]);
  expect(result.items.some((i) => i.batches.some((b) => b.prepared))).toBe(
    false,
  );
});
