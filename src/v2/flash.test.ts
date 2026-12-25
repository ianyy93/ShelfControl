import { it, expect } from "vitest";
import { sample, market, sampleReceipt } from "./sample";
import {
  changeBatch,
  processStock,
  recordPurchase,
  receiptKey,
  receiptIssues,
  readiness,
  assistant,
} from "./domain";
import { confirmation } from "./matching";
const base = recordPurchase(sample, market);
const loin = (s: typeof base) => s.items.find((i) => i.id === "loin")!;
const prep = (s: typeof base, n: number) =>
  processStock(s, s.revision, "loin", "loin-line", "chops", 2.4, 0, [
    { quantity: n, label: "cut", location: "Freezer" },
  ]);
it("blocks expired processing and manual use, preserves explicit discard history", () => {
  const s = structuredClone(base);
  const b = loin(s).batches[0];
  b.expires = "2000-01-01";
  expect(() => prep(s, 14)).toThrow(/Expired/);
  delete b.pending;
  expect(() =>
    changeBatch(s, "loin", b.id, { kind: "consume", quantity: null }),
  ).toThrow(/Expired/);
  const out = changeBatch(s, "loin", b.id, { kind: "discard" });
  expect(loin(out).batches).toHaveLength(0);
  expect(out.history.at(-1)?.description).toContain("discard");
});
it("checks count yield and separates prep from ready", () => {
  expect(readiness(loin(base))).toContain("Prep 2.4 kg");
  for (const n of [999, 1.5, 501]) expect(() => prep(base, n)).toThrow(/yield/);
  expect(loin(prep(base, 14)).batches).toHaveLength(0);
});
const p = structuredClone(sampleReceipt);
p.date = "2026-01-01";
const s = recordPurchase(sample, p);
const other = {
  ...p,
  id: "second",
  date: "2026-01-02",
  receiptRef: "new",
  lines: p.lines.map((l) => ({
    ...l,
    id: "second-" + l.id,
    totalPrice: (l.totalPrice ?? 0) + 0.01,
  })),
};
it("keeps receipt identity and binds separate receipt approval", () => {
  expect(() =>
    recordPurchase(s, { ...other, receiptRef: p.receiptRef }),
  ).toThrow(/duplicate/);
  expect(() => recordPurchase(s, other)).toThrow(/duplicate/);
  const reviewed = {
    revision: s.revision,
    draft: receiptKey(other),
    candidates: receiptIssues(s, other).candidates,
  };
  expect(recordPurchase(s, { ...other, reviewed }).purchases.length).toBe(
    s.purchases.length + 1,
  );
  expect(() =>
    recordPurchase(s, { ...other, date: "2026-01-03", reviewed }),
  ).toThrow();
  expect(
    assistant(JSON.stringify({ ...other, reviewed }), s).reviewed,
  ).toBeUndefined();
});
it("requires totals review and invalidates edited manual price and quantity", () => {
  expect(() => recordPurchase(sample, { ...p, total: 998, tax: 1 })).toThrow(
    /totals/,
  );
  const l = p.lines[0];
  for (const patch of [
    { purchased: 3 },
    { totalPrice: 21 },
    { purchaseUnit: "tray" },
  ])
    expect(confirmation(l, p.store, false)).not.toBe(
      confirmation({ ...l, ...patch }, p.store, false),
    );
});
it("adjusts the matching list once and protects mismatched variants", () => {
  const state = structuredClone(base),
    i = loin(state),
    b = i.batches[0];
  b.quantity = null;
  i.shopping = 3;
  const op = { kind: "resolve" as const, unit: i.unit, quantity: 2, adjust: 2 };
  const run = (x: typeof state) => changeBatch(x, i.id, b.id, op);
  const out = run(state);
  expect(loin(out).shopping).toBe(1);
  expect(() => run(out)).toThrow();
  i.requestedCode = "other";
  expect(() => run(state)).toThrow();
});

import { execute } from "../../staging/commands";
it("applies the same preparation and discard guardrails on trusted commands", () => {
  const state = structuredClone(base),
    b = loin(state).batches[0];
  const command = {
    kind: "process",
    source: "loin",
    target: "chops",
    batch: b.id,
    used: 2.4,
    waste: 0,
    outputs: [{ quantity: 999, location: "Cold", label: "Pack" }],
  };
  expect(() => execute(state, command)).toThrow(/yield/);
  command.outputs[0].quantity = 14;
  expect(loin(execute(state, command)).batches).toHaveLength(0);
  b.expires = "2001-01-01";
  expect(() => execute(state, command)).toThrow(/Expired/);
  delete b.pending;
  const selected = { kind: "batch", item: "loin", batch: b.id };
  expect(() =>
    execute(state, { ...selected, op: { kind: "consume", quantity: null } }),
  ).toThrow(/Expired/);
  expect(
    loin(execute(state, { ...selected, op: { kind: "discard" } })).batches,
  ).toHaveLength(0);
});
it("rechecks receipt metadata, distinct transaction and revision on the server", () => {
  const receipt = { ...other, source: "assistant" as const, total: 90 };
  const submit = (x: typeof s, r: typeof receipt) =>
    execute(x, { kind: "purchase", receipt: r });
  expect(() => submit(s, receipt)).toThrow(/duplicate/);
  const checked = {
    ...receipt,
    reviewed: {
      revision: s.revision,
      candidates: receiptIssues(s, receipt).candidates,
      draft: receiptKey(receipt),
    },
  };
  expect(submit(s, checked).revision).toBe(s.revision + 1);
  expect(() => submit({ ...s, revision: s.revision + 1 }, checked)).toThrow();
  expect(() => submit(s, { ...checked, total: 88 })).toThrow();
});
