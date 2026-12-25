import { yieldReview } from "./domain";
import { it, expect } from "vitest";
import {
  changeBatch,
  processStock,
  recordPurchase,
  recommendations,
  stock,
  today,
  type PurchaseLine,
  type Purchase,
  type State,
} from "./domain";
import { sample } from "./sample";
import {
  groupStock,
  comparison,
  choices,
  quantityText,
  batchRetail,
} from "./Variants";
import { execute } from "../../staging/commands";

function line(
  id: string,
  n: number,
  size?: number,
  brand?: string,
): PurchaseLine {
  return {
    id,
    itemId: "shell",
    name: "Canned shellfish",
    category: "Canned & Preserved Foods",
    purchased: n,
    purchaseUnit: "can",
    inventoryQuantity: n,
    inventoryUnit: "can",
    retail: { brand, size, unit: size ? "g" : undefined },
    totalPrice: n * 4.25,
    label: "",
    location: "Pantry",
    tags: [],
  };
}
function receipt(...lines: PurchaseLine[]): Purchase {
  return {
    id: "example",
    source: "manual",
    date: today(),
    store: "Market",
    lines,
  };
}
const command = (...lines: PurchaseLine[]) =>
  execute(sample, { kind: "purchase", receipt: receipt(...lines) });
const get = (s: State) => s.items.find((i) => i.id === "shell")!;
const build = () =>
  command(
    line("a", 3, 425, "Blue"),
    line("b", 2, 425, "Bay"),
    line("c", 5, 180),
  );
it("counts one stock item across sizes and brands, with one reserve", () => {
  const s = build(),
    i = get(s);
  expect(stock(i).quantity).toBe(10);
  const g = groupStock(s, i, "");
  expect([...g.sizes.keys()]).toEqual(["425 g", "180 g"]);
  expect(g.sizes.get("425 g")!.brands.size).toBe(2);
  expect(quantityText(i, g.sizes.get("425 g")!.batches)).toBe("5 cans");
  expect(quantityText(i, g.sizes.get("180 g")!.batches)).toBe("5 cans");
  i.policy = "reserve";
  i.reserve = 12;
  expect(
    recommendations(s, today())
      .reserves.filter((r) => r.item === i)
      .map((r) => r.gap),
  ).toEqual([2]);
  expect(choices(s, i.id)).toHaveLength(3);
  expect(comparison(s.purchases[0].lines[0])).toBe("CAD 1.00 / 100 g");
});
it("groups equivalent sizes, keeping unknown and volume separate, and rejects incompatible stock", () => {
  const a = line("a", 2, 425);
  const s = command(
    a,
    { ...line("b", 2), retail: { size: 0.425, unit: "kg" } },
    line("c", 1),
    { ...line("d", 1), retail: { size: 425, unit: "ml" } },
  );
  expect([...groupStock(s, get(s), "").sizes.keys()]).toEqual([
    "425 g",
    "",
    "425 ml",
  ]);
  expect(comparison(line("x", 1))).toBeUndefined();
  expect(comparison({ ...a, inventoryQuantity: null })).toBeUndefined();
  expect(() => command(a, { ...line("e", 1), inventoryUnit: "g" })).toThrow();
  expect(() => command({ ...a, retail: { size: 4 } })).toThrow();
  expect(() =>
    recordPurchase(sample, receipt({ ...a, retail: { size: -1, unit: "g" } })),
  ).toThrow();
});
it("preserves split and consume provenance and excludes pending and unknown counts", () => {
  let s = changeBatch(build(), "shell", "a", {
    kind: "split",
    newId: "split",
    quantity: 1,
    location: "Shelf",
    label: "Moved",
  });
  s = changeBatch(s, "shell", "b", { kind: "consume", quantity: 1 });
  const i = get(s);
  expect(stock(i).quantity).toBe(9);
  expect(
    groupStock(s, i, "Shelf").sizes.get("425 g")!.batches[0],
  ).toMatchObject({
    purchaseId: "example",
    lineId: "a",
    retail: { brand: "Blue" },
  });
  i.batches[0].quantity = null;
  i.batches[1].pending = i.id;
  expect(stock(i)).toEqual({ quantity: 6, unknown: 1 });
  expect(s.purchases[0].lines[0].inventoryQuantity).toBe(3);
});
it("keeps prepared packs and ordinary items flat and doesn't transfer a cut's retail size", () => {
  for (const key of ["chops", "cabbage", "noodles"])
    expect(
      groupStock(
        sample,
        sample.items.find((i) => i.id === key)!,
        "",
      ).grouped,
    ).toBe(false);
  const s = command({
    ...line("a", 3, 1000, "Hill"),
    name: "Pork loin",
    category: "Meat & Seafood",
    inventoryUnit: "kg",
    purchaseUnit: "kg",
  });
  const outputs = [{ quantity: 4, label: "Test", location: "Freezer" }];
  const n = processStock(
    s,
    s.revision,
    "shell",
    "a",
    "chops",
    3,
    0,
    outputs,
    yieldReview(s, "shell", "a", "chops", 3, 0, outputs)?.proof,
  );
  expect(get(n).batches).toHaveLength(0);
  expect(
    n.items.find((i) => i.id === "chops")!.batches.at(-1)!.retail,
  ).toBeUndefined();
});
it("reads v10 contents without replacing edited stock, IDs or legacy entries", () => {
  const i = get(build()),
    b = i.batches[0];
  delete b.retail;
  b.quantity = null;
  b.legacy = { quantity: 4, amount: 425, unit: "g", isOpened: true };
  const before = structuredClone(i);
  expect(batchRetail(b)?.size).toBe(425);
  expect(i).toEqual(before);
});
it("keeps the confirmed barcode size on future lines and rejects conflicting variants", () => {
  const code = "036000291452",
    variant = "Original";
  const s = command({ ...line("a", 1, 425, "Bay"), variant, code });
  const next = {
    ...receipt({ ...line("b", 2), retail: undefined, variant, code }),
    id: "second",
  };
  const result = execute(s, { kind: "purchase", receipt: next });
  expect(result.purchases.at(-1)?.lines[0].retail).toEqual({
    size: 425,
    unit: "g",
    brand: "Bay",
  });
  expect(() =>
    execute(s, {
      kind: "purchase",
      receipt: { ...next, lines: [{ ...line("b", 2, 180), variant, code }] },
    }),
  ).toThrow();
  expect(() =>
    execute(s, {
      kind: "details",
      item: "shell",
      batch: "a",
      meta: {
        label: "",
        location: "Shelf",
        tags: [],
        retail: { size: 180, unit: "g" },
      },
    }),
  ).toThrow();
});
it("retains a legacy label after splitting and never treats the split weight as the retail size", () => {
  const s = build(),
    b = get(s).batches[0];
  delete b.retail;
  b.legacy = { quantity: 3, amount: 425, unit: "g" };
  const n = changeBatch(s, "shell", "a", {
    kind: "split",
    quantity: 1,
    newId: "separate",
    location: "Shelf",
    label: "Moved",
  });
  expect(batchRetail(get(n).batches.at(-1)!)?.size).toBe(425);
  expect(batchRetail(get(n).batches[0])?.size).toBe(425);
});
