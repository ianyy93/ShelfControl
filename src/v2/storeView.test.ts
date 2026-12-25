import { it, expect } from "vitest";
import {
  householdDate,
  stock,
  type State,
  type PurchaseLine,
  type Batch,
} from "./domain";
import { sample } from "./sample";
import {
  expiry,
  inventoryRows,
  type Group,
  type Filter,
  type Sort,
} from "./browse";
import { priceHistory, advice, priceBasis, quote, stats } from "./prices";
const day = "2026-03-07";
const batch = (
  id: string,
  quantity: number,
  location: string,
  expires?: string,
  bought?: string,
): Batch => ({ id, quantity, location, expires, bought, label: "", tags: [] });
const item = {
  ...sample.items.find((i) => i.id === "tomatoes")!,
  batches: [
    batch("a", 2, "Shelf", "2026-03-06", "2026-02-15"),
    batch("b", 4, "Fridge", day, "2026-02-17"),
    batch("c", 3, "Shelf", "2026-03-13"),
    batch("d", 1, ""),
  ],
};
const s: State = {
  ...sample,
  items: [
    item,
    {
      ...item,
      id: "x",
      name: "A tin",
      batches: [batch("e", 1, "Shelf", "2026-03-09", "2026-02-16")],
    },
    { ...item, id: "z", name: "Z tin", batches: [batch("f", 2, "Shelf")] },
    { ...item, id: "zero", name: "Empty", batches: [] },
  ],
};
const rows = (sort: Sort, filter: Filter = "all", group: Group = "category") =>
  inventoryRows(s, { sort, day, filter, group });
it("uses the Toronto day before and after DST and seven calendar dates", () => {
  expect(householdDate(new Date("2026-03-08T04:59Z"))).toBe("2026-03-07");
  expect(householdDate(new Date("2026-03-09T04:00Z"))).toBe("2026-03-09");
  expect(item.batches.map((b) => expiry(b, day))).toEqual([
    "expired",
    "soon",
    "soon",
    "unknown",
  ]);
  expect(expiry({ ...item.batches[0], expires: "2026-03-14" }, day)).toBe(
    "later",
  );
});
it("counts matching batches once per location, preserving household totals", () => {
  const match = rows("name", "all", "location").filter((r) => r.item === item);
  expect(
    match.map((r) => [
      r.heading,
      stock({ ...item, batches: r.shown }).quantity,
    ]),
  ).toEqual([
    ["Fridge", 4],
    ["Shelf", 5],
    ["Unassigned", 1],
  ]);
  expect(rows("name", "expired")[0].shown.map((b) => b.id)).toEqual(["a"]);
  expect(
    rows("name", "soon")
      .find((r) => r.item === item)
      ?.shown.map((b) => b.id),
  ).toEqual(["b", "c"]);
  expect(rows("name", "empty")[0].item.id).toEqual("zero");
  expect(stock(item).quantity).toBe(10);
});
it("sorts within groups by the actual extremes and puts undated items last", () => {
  for (const [mode, stamp] of [
    ["newest", "2026-02-17"],
    ["oldest", "2026-02-15"],
    ["early", "2026-03-06"],
    ["late", "2026-03-13"],
  ] as const) {
    const list = rows(mode);
    expect(list[0].stamp).toBe(stamp);
    expect(list[1].item.id).toBe("x");
    expect(list.at(-1)?.stamp).toBe("");
  }
  expect(rows("name")[0].item.id).toBe("x");
  const linked = {
    ...item,
    batches: [
      { ...item.batches[3], purchaseId: "r" },
      { ...item.batches[2], bought: day, legacy: { dateAdded: day } },
    ],
  };
  const result = inventoryRows(
    {
      ...s,
      items: [linked],
      purchases: [
        {
          id: "r",
          store: "Fixture",
          source: "manual",
          date: "2025-11-01",
          lines: [],
        },
      ],
    },
    { sort: "newest", filter: "all", group: "category", day },
  );
  expect(result[0].stamp).toBe("2025-11-01");
});
const line: PurchaseLine = {
  id: "a",
  itemId: item.id,
  name: item.name,
  category: item.category,
  inventoryUnit: "can",
  inventoryQuantity: 2,
  purchaseUnit: "box",
  purchased: 1,
  retail: { brand: "Hill", size: 425, unit: "g" },
  currency: "CAD",
  totalPrice: 8.5,
  label: "",
  location: "",
  tags: [],
};
function history(lines: Partial<PurchaseLine>[]) {
  return priceHistory(
    {
      ...s,
      purchases: lines.map((l, j) => ({
        date: "2026-03-0" + (j + 1),
        store: "Shop",
        id: "p" + j,
        source: "manual",
        lines: [{ ...line, ...l }],
      })),
    },
    item,
    day,
  );
}
it("keeps currencies, sizes and brands separate and compares confirmed counts and net discounts", () => {
  const result = history([
    {},
    { totalPrice: 6.8, discount: 1.7 },
    { currency: "USD" },
    { retail: { brand: "Hill", size: 180, unit: "g" } },
    { retail: { brand: "Coast", size: 425, unit: "g" } },
    { inventoryQuantity: null },
  ]);
  expect(result.excluded).toBe(1);
  expect(result.series.length).toBe(4);
  const g = result.series.find((v) => v.points.length === 2)!;
  expect(stats(g.points, day)).toMatchObject({
    best: 0.8,
    typical: 0.9,
    last: { value: 0.8 },
    enough: true,
  });
  expect(quote(g, 8.5, 2, "can")).toBe(1);
  expect(quote(g, 10, 1, "kg")).toBe(1);
  expect(quote(g, 2, 1, "bag")).toBeUndefined();
  expect(advice(g, day, 0.7)).toContain("Below your typical price");
  expect(advice(g, day, 1.2)).toContain("Above typical");
  expect(advice(g, "2026-07-01", 1)).toContain("90 days");
  expect(
    priceBasis(
      { ...line, inventoryQuantity: null, purchaseUnit: "kg", purchased: 0.85 },
      item,
    )?.value,
  ).toBe(1);
});
it("does not infer a missing legacy basis or use a bag as one individual pack", () => {
  const legacy = {
    priceHistory: [
      { price: 3, quantity: 2, unitStr: "pack", date: day },
      { price: 5, unitStr: "pack", date: day },
      {
        isDiscount: true,
        dealPrice: 6,
        dealQuantity: 4,
        unitStr: "pack",
        date: day,
      },
    ],
  };
  const noodles = { ...item, unit: "pack", legacy };
  const result = priceHistory(s, noodles, day);
  expect(result.excluded).toBe(2);
  expect(result.series[0].points[0].value).toBe(1.5);
  expect(advice(result.series[0], day, 1)).toContain("two dates");
  expect(
    priceBasis(
      {
        ...line,
        retail: undefined,
        purchaseUnit: "bag",
        inventoryUnit: "pack",
        inventoryQuantity: 5,
        totalPrice: 5,
      },
      noodles,
    )?.value,
  ).toBe(1);
  expect(
    priceBasis(
      {
        ...line,
        retail: undefined,
        inventoryQuantity: null,
        purchaseUnit: "bag",
      },
      noodles,
    ),
  ).toBeUndefined();
});

it("separates the two sizes, and never divides an ambiguous legacy $5 row", () => {
  const a = history([
    { inventoryQuantity: 1, totalPrice: 8.5 },
    {
      inventoryQuantity: 1,
      totalPrice: 4.5,
      retail: { brand: "Hill", size: 180, unit: "g" },
    },
  ]);
  expect(a.series.map((g) => [g.each, g.points[0].value])).toEqual([
    [180, 2.5],
    [425, 2],
  ]);
  const raw = {
    price: 5,
    quantity: 2,
    unitStr: "can",
    date: day,
    currency: "CAD",
  };
  const prior = { ...item, legacy: { priceHistory: [raw] } };
  expect(priceHistory(s, prior, day)).toEqual({ excluded: 1, series: [] });
  expect(prior.legacy.priceHistory[0]).toEqual(raw);
  expect(history([{ code: "123" }]).excluded).toBe(1);
});
