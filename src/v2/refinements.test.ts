import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { execute } from "../../staging/commands";
import { sample } from "./sample";
import { readStock } from "./privateStock";
import { applyReview, reviewRows, proposals, type Change } from "./reconcile";
import {
  assistant,
  changeBatch,
  coverage,
  recordPurchase,
  stock,
  recommendations,
  targetEdit,
  sharedCoverage,
  bagSizes,
  type Target,
  type State,
} from "./domain";
import { learnedUse } from "./Consume";
import { suggestion } from "./PrepChoice";
const read = (name: string) => readFileSync("muse/" + name + ".json", "utf8");
const make = (): State => ({
  ...sample,
  nextShop: "2026-01-12",
  items: readStock(read("inventory")).map((x) => x.item),
});
const t: Target = {
  category: "Noodles & Dry Staples",
  mode: "stock",
  unit: "pack",
  quantity: 5,
  except: [],
};
const date = "2026-01-05";
it("combines interchangeable individual packs, never kg or duplicate minimums, preserves exceptions", () => {
  const s = make();
  for (const i of s.items.slice(0, 2)) {
    i.reserve = 6;
    i.policy = "reserve";
  }
  const plan = targetEdit(t)(s);
  const r = recommendations(plan, date);
  expect(r.shared[0]).toMatchObject({ amount: 5, gap: 0 });
  expect(r.shared[0].members).toHaveLength(2);
  expect(r.reserves).toHaveLength(0);
  const own = targetEdit({ ...t, except: [s.items[1].id] })(plan);
  expect(recommendations(own, date).reserves[0].item.id).toBe(s.items[1].id);
  expect(recommendations(own, date).shared[0].amount).toBe(3);
  const off = targetEdit({ ...t, quantity: 0 })(own);
  expect(recommendations(off, date).shared).toHaveLength(0);
  expect(recommendations(off, date).reserves).toHaveLength(2);
  expect(off.plannedMeals).toBe(s.plannedMeals);
  expect(off.plannedSoups).toBe(s.plannedSoups);
});
it("requires estimates for three separate meal categories and prioritizes batch estimates", () => {
  let s = make();
  for (const category of [
    "Frozen Breakfast",
    "Breakfast",
    "Frozen Entrées & Prepared Meals",
  ] as const) {
    const goal: Target = { category, mode: "meals", quantity: 4, except: [] };
    expect(sharedCoverage(s, goal, date)).toMatchObject({
      amount: 0,
      unknown: 1,
    });
    s = targetEdit({ ...goal, rate: 0.5, unit: "pcs" })(s);
    expect(() =>
      targetEdit({ ...goal, mode: "stock", unit: "pcs" })(s),
    ).toThrow();
  }
  expect(recommendations(s, date).shared.map((r) => r.amount)).toEqual([
    2, 1, 0,
  ]);
  s.items[3].mealsPerUnit = 2;
  s.items[3].batches[0].mealEstimate = 3;
  expect(recommendations(s, date).shared[0].amount).toBe(3);
  expect(s.items.at(-1)?.category).toBe("Other");
});
it("excludes pending, soup, expired, pre-shop expiry and unknown amounts", () => {
  const s = make(),
    i = s.items[0];
  for (const patch of [
    { tags: ["soup"] },
    { pending: i.id },
    { expires: "2026-01-04" },
    { expires: "2026-01-08" },
    { quantity: null, mealEstimate: 99 },
  ]) {
    i.batches.push({ ...i.batches[0], id: String(i.batches.length), ...patch });
  }
  expect(sharedCoverage(s, t, date)).toMatchObject({
    pending: true,
    unknown: 1,
    expiring: 1,
    amount: 5,
  });
  i.policy = "weekly";
  i.mealsPerUnit = 1;
  expect(coverage(s.items, i.category, date).meals).toBe(6);
});
it("validates category and prep commands in the trusted adapter", () => {
  const s = make();
  const a = execute(s, { kind: "target", target: t });
  expect(a.targets).toEqual([t]);
  for (const change of [
    { quantity: -1 },
    { unit: "mystery" },
    { except: ["missing"] },
    { mode: "stock", rate: 1 },
    { category: "Breakfast" },
  ])
    expect(() =>
      execute(a, { kind: "target", target: { ...t, ...change } }),
    ).toThrow();
  const i = a.items[0],
    fields = {
      name: i.name,
      category: i.category,
      unit: i.unit,
      policy: i.policy,
      reserve: 0,
      shopping: 0,
    };
  const save = (prep: string | null) =>
    execute(a, { kind: "settings", item: i.id, fields: { ...fields, prep } });
  expect(() => save("missing")).toThrow();
  expect(save(i.id).items[0].prep).toBe(i.id);
  expect(save(null).items[0].prep).toBeNull();
});
it("learns two repeated uses in the same unit without writing a preference", () => {
  let s = make();
  const i = s.items[0];
  for (const n of [1, 1, 0.5]) {
    s = changeBatch(s, i.id, i.batches[0].id, { kind: "consume", quantity: n });
  }
  expect(learnedUse(s, i)).toBe(1);
  expect(s.items[0].consume).toBe("manual");
  expect(learnedUse(s, { ...i, unit: "g" })).toBeUndefined();
  const chops = sample.items.find((i) => i.id === "chops")!;
  let x = structuredClone(sample);
  for (const b of chops.batches)
    x = changeBatch(x, chops.id, b.id, {
      kind: "consume",
      quantity: b.quantity,
    });
  expect(learnedUse(x, chops)).toBe("whole");
});
it("uses saved prep, no prep, repack or a confirmed transform without using names", () => {
  const s = make(),
    i = s.items[0];
  s.events = [{ source: i.id, target: s.items[2].id, made: [{}] }];
  expect(suggestion(s, i)?.id).toBe(s.items[2].id);
  i.prep = i.id;
  expect(suggestion(s, i)?.id).toBe(i.id);
  i.prep = null;
  expect(suggestion(s, i)).toBeUndefined();
});
const change = (s: State): Change => ({
  id: s.items[7].id,
  unit: "can",
  category: s.items[7].category,
  amounts: [4, 3],
  selected: [true, false],
});
it("resumes skipped batches after serialization and proposal reload, leaves approved batches untouched", () => {
  const s = make(),
    c = change(s);
  const a: State = JSON.parse(JSON.stringify(applyReview(s, 0, [c])));
  const rows = reviewRows(a);
  expect(rows[7].approved).toEqual([s.items[7].batches[0].id]);
  expect(proposals(read("proposal"), rows).result.has(c.id)).toBe(true);
  expect(() => applyReview(a, 1, [c])).toThrow();
  const second = { ...c, amounts: [99, 3], selected: [false, true] };
  const b = applyReview(a, 1, [second]);
  expect(b.items[7].batches[0]).toEqual(a.items[7].batches[0]);
  expect(stock(b.items[7]).quantity).toBe(7);
  expect(reviewRows(b)[7].complete).toBe(true);
  expect(b.items[7].legacy).toEqual(s.items[7].legacy);
  expect(() => applyReview(b, 2, [second])).toThrow();
  expect(() => applyReview(a, 1, [{ ...second, unit: "g" }])).toThrow();
  expect(() => applyReview(s, 0, [{ ...c, unit: "g" }])).toThrow();
});
it("locks later edits and legacy v13 review stamps", () => {
  const s = make(),
    c = change(s),
    a = applyReview(s, 0, [c]);
  const edited = changeBatch(a, c.id, a.items[7].batches[1].id, {
    kind: "move",
    location: "Other shelf",
  });
  expect(() =>
    applyReview(edited, 2, [{ ...c, selected: [false, true] }]),
  ).toThrow();
  delete a.stockReviews;
  expect(reviewRows(a)[7].blocked).toMatch(/older review/);
  expect(() =>
    applyReview(a, 1, [{ ...c, selected: [false, true] }]),
  ).toThrow();
});
it("the handoff receipts teach a real catalogue alias only after a confirmed save", () => {
  const s = make(),
    draft = assistant(read("receipt"), s);
  expect(() => recordPurchase(s, draft)).toThrow();
  draft.lines[1].uncertain = false;
  draft.lines[1].itemId = s.items[1].id;
  draft.lines[1].name = s.items[1].name;
  const first = recordPurchase(s, draft);
  const repeat = assistant(read("repeat"), first);
  expect(repeat.lines[0].itemId).toBe(s.items[0].id);
  expect(bagSizes(first, s.items[0].id, repeat.lines[0].code)).toContain(3);
  const next = recordPurchase(first, repeat);
  expect(stock(next.items[0]).quantity).toBe(9);
  expect(stock(next.items[1]).unknown).toBe(1);
});
