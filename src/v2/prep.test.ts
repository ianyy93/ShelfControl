import { yieldReview } from "./domain";
import { it, expect } from "vitest";
import { market, sample } from "./sample";
import {
  recordPurchase,
  stock,
  processStock,
  barcode,
  findAlias,
  recommendations,
  changeBatch,
  today,
  checkPrice,
} from "./domain";
const s = recordPurchase(sample, market);
const rows = (...ns: number[]) =>
  ns.map((quantity) => ({ quantity, label: "Bag", location: "Freezer" }));
it("confirms weighted carrots separately from retail prices", () => {
  const c = s.items.find((i) => i.id === "carrots")!.batches.at(-1)!;
  expect(c.quantity).toBe(2);
  expect(c.cost).toBeCloseTo(0.895);
  checkPrice({ ...market.lines[0], discount: 0.2, totalPrice: 1.59 });
  expect(() => checkPrice({ ...market.lines[0], totalPrice: 2 })).toThrow();
  expect(() => checkPrice({ ...market.lines[0], uncertain: true })).toThrow();
});
it("transforms once with preserved provenance", () => {
  expect(stock(s.items.find((i) => i.id === "loin")!).quantity).toBe(0);
  expect(
    recommendations(s, today()).weekly.find(
      (w) => w.category === "Meat & Seafood",
    )?.pending,
  ).toBe(true);
  const n = processStock(
    s,
    1,
    "loin",
    "loin-line",
    "chops",
    2.4,
    0,
    rows(4, 5, 5),
    yieldReview(s, "loin", "loin-line", "chops", 2.4, 0, rows(4, 5, 5))!.proof,
  );
  const b = n.items.find((i) => i.id === "chops")!.batches.slice(-3);
  expect(b.map((x) => x.quantity)).toEqual([4, 5, 5]);
  expect(b[0]).toMatchObject({
    lineId: "loin-line",
    purchaseId: "market",
    expires: market.lines[1].expires,
  });
  expect(() =>
    processStock(n, 1, "loin", "loin-line", "chops", 2.4, 0, rows(14)),
  ).toThrow();
});
it("reconciles partial input and waste without inflating stock", () => {
  const run = (q: number, w: number, ...ns: number[]) =>
    processStock(s, 1, "wagyu", "wagyu-line", "wagyu", q, w, rows(...ns));
  expect(() => run(800, 0, 700)).toThrow();
  expect(() => run(900, 0, 900)).toThrow();
  const partial = run(400, 10, 390).items.find((i) => i.id === "wagyu")!;
  expect(stock(partial).quantity).toBe(390);
  expect(partial.batches[0].quantity).toBe(400);
  const n = run(800, 0, 250, 300, 250),
    i = n.items.find((i) => i.id === "wagyu")!;
  const after = changeBatch(n, i.id, i.batches[1].id, {
    kind: "consume",
    quantity: null,
  }).items.find((x) => x.id === i.id)!;
  expect(stock(after).quantity).toBe(500);
  expect(after.batches).toHaveLength(2);
});
it("checks GTIN and scopes aliases to a store", () => {
  expect(barcode("036000291452")).toBe("0036000291452");
  expect(() => barcode("036000291453")).toThrow();
  const n = recordPurchase(sample, {
    ...market,
    lines: [
      {
        ...market.lines[0],
        code: "036000291452",
        variant: "Sample",
        alias: "CRT",
      },
    ],
  });
  expect(findAlias(n, "demo market", "crt")?.itemId).toBe("carrots");
  expect(findAlias(n, "other", "crt")).toBeUndefined();
});
