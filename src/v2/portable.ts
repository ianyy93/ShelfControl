import { z } from "zod";
import {
  categories,
  copyForItem,
  validateAction,
  checkPrice,
  knownUnit,
  validDate,
  today,
  id,
  type State,
  checkRetail,
} from "./domain";
const str = z.string().max(500),
  key = str.min(1).max(128),
  num = z.number().finite().min(0).max(1e9),
  date = str.refine(validDate),
  optionalDate = z.union([date, z.literal("")]).optional(),
  cat = z.enum(categories),
  unit = str.refine(knownUnit),
  consume = z.union([z.enum(["manual", "whole"]), num.positive()]).optional();
const retail = z
  .object({
    brand: str.optional(),
    unit: unit.optional(),
    size: num.positive().optional(),
  })
  .strict()
  .optional();
const common = {
  id: key,
  location: str,
  label: str,
  tags: z.array(str),
  expires: optionalDate,
  prepared: z.boolean().optional(),
  code: str.optional(),
  pending: str.optional(),
  currency: str.optional(),
  retail,
};
const evidence = z.record(z.unknown()).optional();
const batch = z
  .object({
    ...common,
    quantity: num.nullable(),
    legacy: evidence,
    bought: optionalDate,
    packageLabel: str.optional(),
    cost: num.optional(),
    mealEstimate: num.optional(),
    parent: key.optional(),
    purchaseId: key.optional(),
    lineId: key.optional(),
  })
  .strict();
const item = z
  .object({
    id: key,
    name: str.min(1),
    category: cat,
    unit: str.min(1),
    policy: z.enum(["weekly", "manual", "reserve"]),
    reserve: num,
    shopping: num,
    shoppingUnit: str.optional(),
    legacy: evidence,
    setupDate: date.optional(),
    prep: key.nullish(),
    consume,
    requestedCode: str.optional(),
    notes: z.string().max(5000).optional(),
    mealsPerUnit: num.optional(),
    batches: z.array(batch),
  })
  .strict();
const line = z
  .object({
    ...common,
    itemId: key,
    name: str,
    category: cat,
    purchased: num.positive(),
    purchaseUnit: unit,
    inventoryQuantity: num.positive().nullable(),
    inventoryUnit: unit,
    consume,
    variant: str.optional(),
    alias: str.optional(),
    basis: num.positive().optional(),
    basisUnit: unit.optional(),
    unitPrice: num.optional(),
    discount: num.optional(),
    uncertain: z.boolean().optional(),
    packsPerBag: num.positive().optional(),
    totalPrice: num.optional(),
  })
  .strict();
const purchase = z
  .object({
    id: key,
    store: str,
    date,
    receiptRef: str.optional(),
    source: z.enum(["manual", "demo", "gemini", "assistant"]),
    lines: z.array(line).min(1),
    original: evidence,
    reviewed: evidence,
    subtotal: num.optional(),
    total: num.optional(),
    tax: num.optional(),
    discount: num.optional(),
  })
  .strict();
const schema = z
  .object({
    revision: num.int(),
    items: z.array(item).min(1).max(1000),
    plannedMeals: num,
    plannedSoups: num,
    nextShop: date,
    history: z.array(
      z.object({ id: key, date, description: z.string().max(10000) }).strict(),
    ),
    purchases: z.array(purchase),
    events: z.array(z.record(z.unknown())).optional(),
    products: z
      .array(
        z
          .object({
            code: key,
            variant: str,
            itemId: key,
            size: num.optional(),
            retail,
            aliases: z.array(z.object({ store: str, text: str }).strict()),
          })
          .strict(),
      )
      .optional(),
    stockReviews: z
      .record(
        z.object({ approved: z.array(key), baseline: z.string() }).strict(),
      )
      .optional(),
    targets: z
      .array(
        z
          .object({
            category: cat,
            mode: z.enum(["stock", "meals", "off"]),
            quantity: num,
            unit: unit.optional(),
            rate: num.positive().optional(),
            except: z.array(key),
          })
          .strict(),
      )
      .optional(),
  })
  .strict();
export type Portable = {
  format: "shelfcontrol-current";
  version: 1;
  state: State;
  digest: string;
};
function ok(x: unknown): asserts x {
  if (!x) throw Error("Invalid inventory transfer");
}
function safe(v: unknown, d = 0) {
  ok(d < 24);
  if (typeof v === "number") ok(Number.isFinite(v));
  if (Array.isArray(v)) {
    for (const x of v) safe(x, d + 1);
    return;
  }
  if (v && typeof v === "object")
    for (const k of Object.keys(v)) {
      const x = (v as Record<string, unknown>)[k];
      ok(
        !/^(?:__proto__|constructor|prototype|ownerId|creatorId|members|uid|userId|email|secret|authorization|credentials|password|token|apiKey|access_token|refresh_token|private_key)$/i.test(
          k,
        ),
      );
      safe(x, d + 1);
    }
}
export async function pack(state: State): Promise<Portable> {
  const payload = {
    format: "shelfcontrol-current" as const,
    version: 1 as const,
    state,
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  ok(bytes.length <= 780000);
  const digest = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
  return { ...payload, digest };
}
export async function inspect(file: Portable) {
  ok(
    file?.format === "shelfcontrol-current" &&
      file.version === 1 &&
      Object.keys(file).length === 4,
  );
  safe(file);
  const s = file.state;
  ok((await pack(s)).digest === file.digest);
  schema.parse(s);
  const ids = new Set(s.items.map((i) => i.id)),
    receipts = new Map(s.purchases.map((p) => [p.id, p])),
    batches = new Set<string>();
  ok(ids.size === s.items.length && receipts.size === s.purchases.length);
  for (const i of s.items) {
    ok(
      knownUnit(i.unit) ||
        (!i.setupDate &&
          i.legacy &&
          i.batches.every((b) => b.quantity === null)),
    );
    validateAction(i.consume, i.unit);
    for (const b of i.batches) {
      ok(!batches.has(b.id));
      batches.add(b.id);
      checkRetail(b.retail);
      if (b.purchaseId || b.lineId)
        ok(
          receipts
            .get(b.purchaseId || "")
            ?.lines.some((l) => l.id === b.lineId),
        );
    }
  }
  for (const p of s.purchases) {
    ok(new Set(p.lines.map((l) => l.id)).size === p.lines.length);
    for (const l of p.lines) {
      ok(ids.has(l.itemId));
      checkRetail(l.retail);
      checkPrice(l);
      if (l.packsPerBag !== undefined)
        ok(
          l.purchaseUnit === "bag" &&
            Number.isSafeInteger(l.packsPerBag) &&
            Number.isSafeInteger(l.purchased) &&
            l.inventoryQuantity === l.purchased * l.packsPerBag,
        );
    }
  }
  for (const p of s.products ?? []) {
    ok(ids.has(p.itemId));
    checkRetail(p.retail);
  }
  for (const [k, r] of Object.entries(s.stockReviews ?? {}))
    ok(ids.has(k) && new Set(r.approved).size === r.approved.length);
  ok(
    new Set(s.targets?.map((t) => t.category)).size ===
      (s.targets?.length ?? 0),
  );
  for (const t of s.targets ?? [])
    ok(t.except.every((k) => ids.has(k)) && (t.mode !== "stock" || t.unit));
  for (const e of s.events ?? []) {
    const op = e.op as { kind?: string; batch?: unknown };
    if (op?.kind === "found") {
      const b = batch.parse(op.batch);
      ok(
        validDate(String(e.date)) &&
          ids.has(String(e.itemId)) &&
          e.batchId === b.id &&
          !!b.quantity &&
          !b.purchaseId &&
          b.cost === undefined,
      );
      continue;
    }
    ok(validDate(String(e.date)) && batch.safeParse(e.before).success);
    if (e.source)
      ok(
        ids.has(String(e.source)) &&
          ids.has(String(e.target)) &&
          z.array(batch).safeParse(e.made).success,
      );
    else
      ok(
        ids.has(String(e.itemId)) &&
          typeof e.batchId === "string" &&
          e.op &&
          typeof e.op === "object" &&
          [
            "consume",
            "resolve",
            "move",
            "split",
            "discard",
            "physical",
          ].includes(String((e.op as { kind: string }).kind)),
      );
  }
  return s;
}
export async function seedEmpty(current: State, file: Portable) {
  ok(
    current.revision === 0 &&
      !current.items.length &&
      !current.purchases.length &&
      !current.history.length &&
      !current.events?.length &&
      !current.targets?.length &&
      !current.products?.length &&
      !current.stockReviews,
  );
  const s = await inspect(file);
  return {
    ...s,
    revision: 1,
    history: [
      ...s.history,
      {
        id: id(),
        date: today(),
        description:
          "Owner imported saved inventory · source revision " +
          s.revision +
          " · SHA256 " +
          file.digest,
      },
    ],
  };
}
export function countBatch(
  s: State,
  itemId: string,
  batchId: string,
  n: number,
  revision: number,
) {
  const out = copyForItem(s, itemId),
    i = out.items.find((x) => x.id === itemId),
    b = i?.batches.find((x) => x.id === batchId);
  ok(
    s.revision === revision && i && b && !b.pending && num.safeParse(n).success,
  );
  const before = structuredClone(b);
  if (b.quantity !== n) {
    delete b.mealEstimate;
    delete b.cost;
  }
  b.quantity = n;
  out.revision++;
  (out.events ??= []).push({
    itemId,
    batchId,
    before,
    date: today(),
    op: { kind: "physical", quantity: n },
  });
  out.history.push({
    id: id(),
    date: today(),
    description:
      "Counted " +
      i.name +
      " · " +
      b.location +
      " · " +
      (before.quantity ?? "?") +
      " → " +
      n +
      " " +
      i.unit,
  });
  return out;
}

const discovery = z
  .object({
    item: key,
    unit,
    quantity: num.positive(),
    location: str.trim().min(1).max(120),
    label: str.trim().max(120),
    expires: optionalDate,
    retail,
  })
  .strict();
export function foundStock(s: State, revision: number, input: unknown) {
  const d = discovery.parse(input);
  const out = copyForItem(s, d.item),
    i = out.items.find((x) => x.id === d.item);
  ok(revision === s.revision && i && i.unit === d.unit);
  checkRetail(d.retail);
  const b = {
    id: id(),
    quantity: d.quantity,
    location: d.location,
    label: d.label,
    expires: d.expires || undefined,
    retail: d.retail,
    tags: [],
  };
  i.batches.push(b);
  out.revision++;
  (out.events ??= []).push({
    date: today(),
    itemId: i.id,
    batchId: b.id,
    stockUnit: i.unit,
    op: { kind: "found", batch: structuredClone(b) },
  });
  out.history.push({
    id: id(),
    date: today(),
    description:
      "Found stock · " +
      i.name +
      " · " +
      b.location +
      " · " +
      b.quantity +
      " " +
      i.unit +
      " · " +
      b.label,
  });
  return out;
}
