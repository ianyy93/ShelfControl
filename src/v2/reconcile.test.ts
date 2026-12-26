import { it, expect } from "vitest";
import { readStock } from "./privateStock";
import {
  applyReview,
  reviewRows,
  proposals,
  suggest,
  type Change,
} from "./reconcile";
import { inventoryRows } from "./browse";
import {
  assistant,
  changeBatch,
  recordPurchase,
  stock,
  type State,
} from "./domain";
import { candidates, confirmation } from "./matching";
import { sample } from "./sample";
const tin = {
  name: "Tins",
  category: "pantry",
  inventoryQuantity: 10,
  inventoryEntries: [425, 180].map((amount) => ({
    amount,
    unit: "g",
    quantity: 5,
    location: "Shelf",
    brand: "Hill",
  })),
  priceHistory: [{ price: 8, quantity: 2, date: "2026-01-01" }],
  activityHistory: [{ type: "added", quantity: 10 }],
};
const copy = (...items: unknown[]): State => ({
  ...sample,
  items: readStock(
    JSON.stringify({ format: "shelfcontrol-stock-v1", items }),
  ).map((r) => r.item),
});
const plan = {
  source: tin,
  unit: "can",
  category: "Canned & Preserved Foods",
  batches: ["packages", "packages"],
};
const json = (...changes: unknown[]) =>
  JSON.stringify({ format: "shelfcontrol-stock-review", version: 1, changes });
const correction = (s: State): Change => ({
  id: s.items[0].id,
  category: "Canned & Preserved Foods",
  unit: "can",
  amounts: [5, 5],
  selected: [true, true],
});
it("compares complete saved source, including price, activity and entry order, rejects ambiguous or invalid inputs", () => {
  const rows = reviewRows(copy(tin));
  expect(proposals(json(plan), rows).result.size).toBe(1);
  for (const change of [
    { inventoryEntries: [...tin.inventoryEntries].reverse() },
    { priceHistory: [] },
    { activityHistory: [] },
    { inventoryQuantity: 11 },
  ]) {
    expect(
      proposals(json({ ...plan, source: { ...tin, ...change } }), rows).skipped,
    ).toBe(1);
  }
  expect(proposals(json(plan), reviewRows(copy(tin, tin))).skipped).toBe(1);
  expect(proposals(json(plan, plan), rows).result.size).toBe(0);
  for (const bad of [
    { unit: "scoop" },
    { batches: [5, 5] },
    { quantities: [5, 5] },
    { category: "pantry" },
    { source: { ...tin, creatorId: "omit" } },
  ])
    expect(() => proposals(json({ ...plan, ...bad }), rows)).toThrow();
});
it("supports older projections without trusting incoming brand or currency", () => {
  const old = {
    ...tin,
    inventoryEntries: tin.inventoryEntries.map((e) => ({
      ...e,
      brand: undefined,
    })),
  };
  const s = copy(old);
  expect(proposals(json(plan), reviewRows(s)).result.size).toBe(1);
  expect(
    applyReview(s, 0, [correction(s)]).items[0].batches[0].retail?.brand,
  ).toBeUndefined();
});
it("keeps original, history, IDs and package sizes with no duplicated stock or replay", () => {
  const s = copy(tin),
    r = reviewRows(s)[0],
    c = correction(s);
  expect(suggest(r, 0, "can", "packages")).toBe(5);
  expect(suggest(r, 0, "can", "contents")).toBeNull();
  const out = applyReview(s, 0, [c]);
  expect(out.items[0].legacy).toEqual(s.items[0].legacy);
  expect(out.items[0].batches.map((b) => b.id)).toEqual(
    s.items[0].batches.map((b) => b.id),
  );
  expect(out.items[0].batches.map((b) => b.retail?.size)).toEqual([425, 180]);
  expect(stock(out.items[0]).quantity).toBe(10);
  expect(out.history).toHaveLength(1);
  expect(() => applyReview(out, 0, [c])).toThrow();
  expect(() => applyReview(out, 1, [c])).toThrow();
  expect(proposals(json(plan), reviewRows(out)).skipped).toBe(1);
});
it("protects edits, selected batches and atomic all-or-nothing validation", () => {
  const s = copy(tin, { ...tin, name: "Other tins" }),
    c = correction(s);
  const edited = changeBatch(s, c.id, s.items[0].batches[0].id, {
    kind: "consume",
    quantity: 1,
  });
  expect(proposals(json(plan), reviewRows(edited)).skipped).toBe(1);
  expect(() => applyReview(edited, 1, [c])).toThrow();
  const partial = { ...c, selected: [true, false] };
  expect(() => applyReview(s, 0, [partial])).toThrow();
  expect(
    applyReview(s, 0, [{ ...partial, unit: "g" }]).items[0].batches[1],
  ).toEqual(s.items[0].batches[1]);
  expect(() =>
    applyReview(s, 0, [c, { ...c, id: s.items[1].id, amounts: [1.5, -1] }]),
  ).toThrow();
  expect(s.items[0].unit).toBe("g");
});
it("supports explicit pack contents and declines mass to portion, unknown, opened or inconsistent amounts", () => {
  const row = (e: object) =>
    reviewRows(
      copy({
        name: "Noodles",
        inventoryQuantity: 2,
        inventoryEntries: [{ quantity: 2, unit: "pack", amount: 3, ...e }],
      }),
    )[0];
  expect(suggest(row({}), 0, "pack", "contents")).toBe(6);
  expect(suggest(row({ unit: "servings" }), 0, "pack", "contents")).toBeNull();
  expect(suggest(row({ unit: "servings" }), 0, "pack", "individual")).toBe(6);
  expect(
    suggest(row({ unit: "kg", amount: 1.2 }), 0, "pack", "individual"),
  ).toBeNull();
  expect(
    suggest(row({ label: "Variable weight" }), 0, "pack", "contents"),
  ).toBeNull();
  for (const e of [
    { isOpened: true },
    { quantity: 2.99 },
    { amount: undefined },
    { unit: "kg", amount: 1.2 },
    { quantity: 1 },
    { amount: 2.99 },
  ])
    expect(suggest(row(e), 0, "pack", "contents")).toBeNull();
  expect(
    suggest(row({ unit: "kg", amount: 1.2 }), 0, "portion", "contents"),
  ).toBeNull();
});
it("hides only known empty stock, search and filters can reveal it", () => {
  const s = copy(
    { name: "Unknown", inventoryQuantity: 2 },
    { name: "Zero", inventoryQuantity: 0 },
    { name: "Pending", inventoryQuantity: 0, unprocessedQuantity: 1 },
  );
  const opt = {
    day: "2026-01-01",
    group: "category",
    sort: "name",
    filter: "all",
  } as const;
  expect(inventoryRows(s, opt).map((r) => r.item.name)).toEqual([
    "Pending",
    "Unknown",
  ]);
  expect(inventoryRows(s, { ...opt, showEmpty: true })).toHaveLength(3);
  expect(inventoryRows(s, { ...opt, search: "zero" })[0].item.name).toBe(
    "Zero",
  );
  expect(inventoryRows(s, { ...opt, filter: "empty" })).toHaveLength(1);
});
const product = {
  code: "0036000291452",
  itemId: "tomatoes",
  variant: "Large",
  retail: { brand: "Hill", size: 425, unit: "g" },
  aliases: [{ store: "market", text: "tin123" }],
};
const catalogue = { ...sample, products: [product] };
const input = { itemId: "", name: "TIN123", inventoryUnit: "can" };
it("ranks exact barcode and store alias, flags mismatched brand, size and unit, handles fuzzy names", () => {
  const match = candidates(catalogue, "Market", {
    ...input,
    code: "036000291452",
    retail: { brand: "Bay", size: 180, unit: "g" },
    inventoryUnit: "pcs",
  })[0];
  expect(match.reason).toBe("Exact barcode");
  expect(match.conflict).toBe("brand, size, unit");
  expect(candidates(catalogue, "Market", input)[0].reason).toBe("Store alias");
  expect(candidates(catalogue, "Elsewhere", input)).toHaveLength(0);
  expect(
    candidates(catalogue, "", { ...input, name: "Canned tomatos" })[0].item.id,
  ).toBe("tomatoes");
});
it("treats conflicting assistant IDs and units as unconfirmed and learns an alias only after recording", () => {
  const receipt = {
    id: "demo-test",
    store: "Market",
    date: "2026-01-01",
    lines: [
      {
        name: "Test Tin",
        code: "036000291452",
        itemId: "carrots",
        purchased: 1,
        purchaseUnit: "can",
        inventoryQuantity: 4,
        inventoryUnit: "kg",
      },
    ],
  };
  const p = assistant(JSON.stringify(receipt), catalogue);
  const l = p.lines[0];
  expect(l).toMatchObject({
    itemId: "tomatoes",
    inventoryQuantity: null,
    uncertain: true,
  });
  expect(() => recordPurchase(catalogue, p)).toThrow();
  expect(confirmation(l, p.store, true)).not.toBe(
    confirmation({ ...l, inventoryQuantity: 3 }, p.store, true),
  );
  l.uncertain = false;
  const out = recordPurchase(catalogue, p);
  expect(out.products[0].aliases).toContainEqual({
    store: "market",
    text: "test tin",
  });
  expect(product.aliases).toHaveLength(1);
  expect(() => recordPurchase(out, p)).toThrow();
});

it("reviews a synthetic 205-item file and atomically updates only the 79 selected entries", () => {
  const items = Array.from({ length: 205 }, (_, j) => ({
    ...tin,
    name: "Shelf fixture " + j,
  }));
  const s = copy(...items);
  const rows = reviewRows(s);
  const draft = proposals(
    json(
      ...items.slice(0, 156).map((source, j) => ({
        ...plan,
        source,
        batches: j < 79 ? plan.batches : ["check", "check"],
      })),
    ),
    rows,
  );
  expect(draft.result.size).toBe(156);
  const changes = rows
    .slice(0, 79)
    .map((r) => ({ ...correction(s), id: r.item.id }));
  const out = applyReview(s, 0, changes);
  expect(out.revision).toBe(1);
  expect(out.history).toHaveLength(79);
  expect(out.items.slice(79)).toEqual(s.items.slice(79));
  expect(
    out.items
      .slice(0, 79)
      .every((i) => i.unit === "can" && stock(i).quantity === 10),
  ).toBe(true);
  expect(() =>
    applyReview(s, 0, [...changes, { ...changes[0], id: "missing" }]),
  ).toThrow();
  expect(s.history).toHaveLength(0);
});
it("never treats a unitless external quantity as a confirmed stock count", () => {
  const draft = assistant(
    JSON.stringify({
      id: "receipt-no-unit",
      date: "2026-01-01",
      store: "Market",
      lines: [
        {
          name: "Canned tomatoes",
          purchased: 1,
          purchaseUnit: "tray",
          inventoryQuantity: 6,
        },
      ],
    }),
    sample,
  );
  expect(draft.lines[0]).toMatchObject({
    inventoryQuantity: null,
    inventoryUnit: "can",
    uncertain: true,
  });
  expect(() => recordPurchase(sample, draft)).toThrow();
});

import { groupChange } from "./reconcile";
import { portions, shortcut, today, convert } from "./domain";
it("uses container counts as pieces only with explicit review, preserving sizes, ids and originals", () => {
  const state = copy(tin);
  const row = reviewRows(state)[0];
  const c = { ...plan, unit: "pcs", packageLabel: "can" };
  const p = proposals(json(c), [row]).result.get(row.item.id)!;
  const change = groupChange(row, p)!;
  expect(change.amounts).toEqual([5, 5]);
  expect(convert(1, "can", "pcs")).toBeNull();
  const out = applyReview(state, state.revision, [change]);
  const i = out.items[0];
  expect(
    i.batches.map((b) => [b.quantity, b.retail?.size, b.packageLabel]),
  ).toEqual([
    [5, 425, "can"],
    [5, 180, "can"],
  ]);
  expect(i.batches.map((b) => b.id)).toEqual(row.item.batches.map((b) => b.id));
  expect(i.legacy).toEqual(row.item.legacy);
  expect(groupChange(reviewRows(out)[0], p)).toBeUndefined();
  expect(() => applyReview(out, out.revision, [change])).toThrow();
  for (const patch of [
    { isOpened: true },
    { label: "variable" },
    { quantity: 0 },
  ]) {
    const changed = copy({
      ...tin,
      inventoryEntries: tin.inventoryEntries.map((e) => ({ ...e, ...patch })),
    });
    expect(groupChange(reviewRows(changed)[0], p)).toBeUndefined();
  }
  expect(groupChange(row, { ...p, packageLabel: "bag" })).toBeUndefined();
});
it("counts confirmed portions separately from their contents and keeps partial stock together", () => {
  const state = copy({
    ...tin,
    inventoryEntries: [4, 5].map((amount) => ({
      quantity: 1,
      unit: "pcs",
      amount,
    })),
    inventoryQuantity: 2,
  });
  const i = state.items[0];
  expect(portions(i, today()).count).toBe(0);
  const out = applyReview(state, state.revision, [
    {
      id: i.id,
      category: "Meat & Seafood",
      unit: "pcs",
      amounts: [4, 5],
      selected: [true, true],
      portions: [true, true],
    },
  ]);
  const used = changeBatch(out, i.id, i.batches[1].id, {
    kind: "consume",
    quantity: 1,
  }).items[0];
  expect(portions(used, today())).toMatchObject({ count: 2, amount: 8 });
  expect(shortcut(used, used.batches[1])?.quantity).toBe(4);
  used.batches[1].pending = i.id;
  expect(portions(used, today()).amount).toBe(4);
  used.batches[0].expires = "2000-01-01";
  expect(portions(used, today()).count).toBe(0);
});
