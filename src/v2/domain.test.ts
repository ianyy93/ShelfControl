import { it, expect, vi } from "vitest";
import {
  assistant,
  bagCount,
  bagSizes,
  upgradeSample,
  changeBatch,
  convert,
  coverage,
  dryRun,
  recordPurchase,
  recommendations,
  stock,
  today,
  validatePurchase,
} from "./domain";
import { sample, sampleReceipt, legacyExample } from "./sample";
import { scan } from "./integration";
import sharp from "sharp";
import manifest from "../../public/manifest.json";
it("retains the receipt and purchase links through resolution, split, move and use", () => {
  let s = recordPurchase(sample, sampleReceipt);
  const pork = () => s.items.find((i) => i.id === "chops")!;
  expect(stock(pork())).toEqual({ quantity: 9, unknown: 1 });
  s = changeBatch(s, "chops", "demo-line-2", {
    kind: "resolve",
    quantity: 9,
    unit: "pcs",
  });
  s = changeBatch(s, "chops", "demo-line-2", {
    kind: "split",
    quantity: 4,
    newId: "new",
    label: "Bag A",
    location: "Freezer",
  });
  expect(
    pork()
      .batches.slice(-2)
      .map((b) => [b.quantity, b.purchaseId]),
  ).toEqual([
    [5, sampleReceipt.id],
    [4, sampleReceipt.id],
  ]);
  s = changeBatch(s, "chops", "new", { kind: "move", location: "Fridge" });
  expect(pork().batches.at(-1)?.location).toBe("Fridge");
  s = changeBatch(s, "chops", "new", { kind: "consume", quantity: null });
  expect(stock(pork()).quantity).toBe(14);
  expect(s.purchases).toEqual([sampleReceipt]);
  expect(() =>
    changeBatch(s, "chops", "new", { kind: "consume", quantity: null }),
  ).toThrow();
});
it("does not infer packs or reduce mismatched shopping units", () => {
  expect(convert(2, "pack", "pcs")).toBeNull();
  const s = structuredClone(sample);
  s.items[0].shopping = 3;
  s.items[0].shoppingUnit = "bag";
  s.items[2].shopping = 9;
  expect(
    recordPurchase(s, sampleReceipt)
      .items.map((i) => i.shopping)
      .slice(0, 3),
  ).toEqual([3, 0, 9]);
  s.items[0].shoppingUnit = "heads";
  expect(recordPurchase(s, sampleReceipt).items[0].shopping).toBe(2);
});
it("rejects duplicate keys, reordered lines and reused references atomically", () => {
  const s = recordPurchase(sample, sampleReceipt);
  const lines = sampleReceipt.lines
    .map((l) => ({ ...l, id: l.id + "x" }))
    .reverse();
  for (const patch of [
    { id: "new", lines, receiptRef: undefined },
    { id: "new", lines: lines.slice(1) },
    { lines: lines.slice(1), receiptRef: "new" },
  ])
    expect(() => recordPurchase(s, { ...sampleReceipt, ...patch })).toThrow(
      /duplicate/,
    );
  expect(s.revision).toBe(1);
});
it("excludes soup and expired batches, preserves fractional estimates", () => {
  const s = structuredClone(sample);
  s.items[0].batches[0].mealEstimate = 2;
  expect(coverage(s.items, "Vegetables", today()).meals).toBe(3);
  s.items[1].batches[0].expires = "2020-01-01";
  const next = changeBatch(s, "cabbage", "cab1", {
    kind: "consume",
    quantity: 0.5,
  });
  const r = recommendations(next, today());
  expect(r.weekly[0].gap).toBe(4);
  expect(r.soups).toHaveLength(2);
  expect(r.expiring).toHaveLength(2);
  expect(r.reserves.find((x) => x.item.id === "noodles")?.gap).toBe(2);
});
it("preserves legacy data, flags ambiguous categories and never invents counts", () => {
  const rows = [
    ...legacyExample,
    {
      category: "Pantry",
      name: "Dry",
      inventoryEntries: [{ quantity: 3, unit: "pcs" }],
    },
    {
      name: "Food",
      category: "Frozen",
      inventoryEntries: [{ quantity: 2, unit: "g", amount: 250 }],
    },
  ];
  const r = dryRun(rows);
  expect(r.version).toBe(2);
  expect(r.review).toEqual(["Market greens", "Dry", "Food"]);
  expect(r.items.map((i) => i.legacy)).toEqual(rows);
  expect(r.items.map((i) => i.batches[0].quantity)).toEqual([null, null, 500]);
});
it("uses the same validation for assistant and manual drafts", () => {
  const p = assistant(JSON.stringify(sampleReceipt), sample);
  expect(p.source).toBe("assistant");
  expect(recordPurchase(sample, p).purchases).toHaveLength(1);
  expect(() =>
    assistant(JSON.stringify({ ...p, date: "2025-02-30" }), sample),
  ).toThrow();
  expect(() =>
    validatePurchase(
      { ...p, lines: [{ ...p.lines[0], inventoryQuantity: -1 }] },
      sample,
    ),
  ).toThrow();
});
it("maps a mocked Worker response without inventing inventory", async () => {
  vi.stubGlobal(
    "FileReader",
    class {
      result = "data:image/png;base64,AA";
      onload!: () => void;
      readAsDataURL() {
        this.onload();
      }
    },
  );
  const request = vi.fn().mockResolvedValue(
    Response.json({
      store: "Demo",
      dateBought: today(),
      items: [
        {
          name: "Pork chops",
          quantity: 1,
          unit: "tray",
          priceQuantity: 1,
          priceUnit: "tray",
          price: 9,
        },
      ],
    }),
  );
  vi.stubGlobal("fetch", request);
  try {
    const p = await scan(
      new File([], "demo.png", { type: "image/png" }),
      sample,
    );
    expect(request).toHaveBeenCalledOnce();
    expect(p.lines[0]).toMatchObject({
      itemId: "chops",
      inventoryQuantity: null,
      inventoryUnit: "pcs",
      totalPrice: 9,
    });
    validatePurchase(p, sample);
  } finally {
    vi.unstubAllGlobals();
  }
});
it("decodes every manifest and Apple PNG at declared size", async () => {
  expect(manifest.icons.map((i) => i.purpose)).toContain("maskable");
  for (const i of [
    ...manifest.icons,
    { src: "/shelf-180.png", sizes: "180x180" },
  ]) {
    const m = await sharp("public" + i.src).metadata();
    expect(m.format).toBe("png");
    expect(m.width + "x" + m.height).toBe(i.sizes);
  }
});
it("keeps weekly reserves out of ordinary coverage", () => {
  const s = structuredClone(sample);
  s.items[0].reserve = 0.5;
  expect(coverage(s.items, "Vegetables", today()).meals).toBe(2);
});
it("keeps the only stock unit on the item", () => {
  for (const [key, u, n] of [
    ["bones", "portion", 1],
    ["chops", "pcs", 9],
    ["noodles", "pack", 4],
  ] as const) {
    const item = sample.items.find((i) => i.id === key)!;
    expect(item.unit).toBe(u);
    expect(stock(item).quantity).toBe(n);
    for (const b of item.batches) expect(b).not.toHaveProperty("unit");
  }
  expect(
    stock(
      sample.items.find((i) => i.id === "bones")!,
      today(),
      true,
    ).quantity,
  ).toBe(0);
});
it("preserves ambiguous legacy measurements and requires confirmation", () => {
  const rows = ["Soup bones", "Pork chops", "Instant noodles"].map(
    (name, j) => ({
      name,
      category: "Meat & Seafood",
      inventoryEntries: [
        { quantity: 1, amount: 2, unit: ["kg", "bag", "pcs"][j] },
      ],
    }),
  );
  const r = dryRun(rows);
  expect(r.review).toEqual(rows.map((x) => x.name));
  expect(r.items.map((i) => i.unit)).toEqual(["portion", "pcs", "pack"]);
  expect(r.items.map((i) => i.legacy)).toEqual(rows);
  expect(r.items.every((i) => stock(i).unknown === 1)).toBe(true);
});
it("upgrades a saved review without interpreting kilograms as portions", () => {
  const old = structuredClone(sample);
  const i = old.items.find((i) => i.id === "bones")!;
  i.unit = "kg";
  Object.assign(i.batches[0], { quantity: 0.7, unit: "kg" });
  const next = upgradeSample(old);
  const bones = next.items.find((i) => i.id === "bones")!;
  expect(bones.unit).toBe("portion");
  expect(bones.batches[0]).toMatchObject({
    quantity: null,
    legacy: { quantity: 0.7, unit: "kg" },
  });
  expect(upgradeSample(next)).toEqual(next);
  const resolved = changeBatch(next, "bones", "bone1", {
    kind: "resolve",
    quantity: 2,
    unit: "portion",
  });
  expect(stock(resolved.items.find((i) => i.id === "bones")!).quantity).toBe(2);
});
const noodleLine = {
  ...sampleReceipt.lines[0],
  itemId: "noodles",
  name: "Instant noodles",
  inventoryUnit: "pack",
  category: "Noodles & Dry Staples" as const,
};
it("keeps separate bag prices while consuming individual packs", () => {
  const s = structuredClone(sample);
  const noodles = s.items.find((i) => i.id === "noodles")!;
  noodles.batches = [];
  noodles.shopping = 9;
  const lines = [
    { ...noodleLine, ...bagCount(1, 3), id: "a", totalPrice: 2.75 },
    { ...noodleLine, ...bagCount(1, 5), id: "b", totalPrice: 4.5 },
  ];
  const recorded = recordPurchase(s, { ...sampleReceipt, lines });
  const i = recorded.items.find((i) => i.id === "noodles")!;
  expect(stock(i).quantity).toBe(8);
  expect(i.shopping).toBe(1);
  expect(i.batches.map((b) => b.quantity)).toEqual([3, 5]);
  const next = changeBatch(recorded, i.id, "a", {
    kind: "consume",
    quantity: 1,
  });
  expect(stock(next.items.find((x) => x.id === i.id)!).quantity).toBe(7);
  expect(next.purchases[0].lines).toEqual(lines);
});
it("suggests sizes only for the same product and never applies one by default", () => {
  const s = recordPurchase(sample, {
    ...sampleReceipt,
    lines: [{ ...noodleLine, ...bagCount(2, 6) }],
  });
  expect(bagSizes(s, "noodles")).toEqual([3, 4, 5, 6]);
  expect(bagSizes(s, "other")).toEqual([3, 4, 5]);
  expect(bagCount(2).inventoryQuantity).toBeNull();
  expect(bagCount(2, 4).inventoryQuantity).toBe(8);
});
it("rejects invalid bag counts, sizes and contradictory conversions", () => {
  for (const values of [
    bagCount(0.5, 4),
    bagCount(2, 1.5),
    bagCount(1, 0),
    { ...bagCount(2, 3), inventoryQuantity: 5 },
  ]) {
    expect(() =>
      recordPurchase(sample, {
        ...sampleReceipt,
        lines: [{ ...noodleLine, ...values }],
      }),
    ).toThrow();
  }
});
it("normalizes mixed mass and volume, keeping receipt quantities and prices", () => {
  const lines = [
    ["g", 500],
    ["kg", 0.5],
  ].map(([u, q], j) => ({
    ...sampleReceipt.lines[0],
    id: "mass" + j,
    itemId: "loin",
    name: "Whole pork loin",
    inventoryUnit: String(u),
    inventoryQuantity: Number(q),
    purchaseUnit: String(u),
    purchased: Number(q),
    unitPrice: 2.99,
    basis: 1,
    basisUnit: "kg",
    totalPrice: 1.5,
  }));
  const next = recordPurchase(sample, { ...sampleReceipt, lines });
  expect(stock(next.items.find((i) => i.id === "loin")!).quantity).toBe(1);
  expect(next.purchases.at(-1)?.lines).toEqual(lines);
  expect(convert(1, "lb", "oz")).toBe(16);
  expect(convert(16, "oz", "lb")).toBe(1);
  expect(convert(1, "L", "mL")).toBe(1000);
  expect(convert(1, "tray", "pcs")).toBeNull();
  expect(convert(1, "g", "pcs")).toBeNull();
  expect(convert(1, "fl oz", "oz")).toBeNull();
  const price = 2.99 * convert(1, "lb", "kg")!;
  expect(price.toFixed(2)).toBe("1.36");
  expect(price * convert(1, "kg", "lb")!).toBeCloseTo(2.99, 12);
});
