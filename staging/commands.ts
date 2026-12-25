import { z } from "zod";
import {
  categories,
  targetEdit,
  type Target,
  changeBatch,
  processStock,
  recordPurchase,
  retailKey,
  editItem,
  validDate,
  validateAction,
  id,
  today,
  unit,
  knownUnit,
  type State,
} from "../src/v2/domain";
import assert from "node:assert/strict";
export const key = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const text = z.string().trim().max(180),
  name = text.min(1),
  amount = z.number().finite().min(0).max(1e8),
  positive = amount.positive(),
  date = text.refine((s) => !s || validDate(s)),
  tags = z.array(text).max(12),
  consume = z.union([positive, z.enum(["manual", "whole"])]),
  category = z.enum(categories);
const retail = z
  .object({
    brand: z.string().trim().max(100).optional(),
    size: positive.optional(),
    unit: name.optional(),
  })
  .strict()
  .refine((v) =>
    v.size === undefined ? v.unit === undefined : !!v.unit && knownUnit(v.unit),
  )
  .optional();
const line = z
  .object({
    id: key,
    itemId: key,
    name,
    category,
    purchased: positive,
    purchaseUnit: name,
    inventoryUnit: name,
    inventoryQuantity: positive.nullable(),
    location: text,
    label: text,
    tags,
    expires: date.optional(),
    consume: consume.optional(),
    prepared: z.boolean().optional(),
    code: text.optional(),
    variant: text.optional(),
    retail,
    alias: text.optional(),
    pending: z.union([key, z.literal("")]).optional(),
    currency: text.optional(),
    basis: positive.optional(),
    basisUnit: text.optional(),
    unitPrice: amount.optional(),
    discount: amount.optional(),
    uncertain: z.boolean().optional(),
    packsPerBag: positive.optional(),
    totalPrice: amount.optional(),
  })
  .strict();
const receipt = z
  .object({
    id: name,
    store: name,
    date: name,
    receiptRef: text.optional(),
    subtotal: z.number().optional(),
    total: z.number().optional(),
    tax: z.number().optional(),
    discount: z.number().optional(),
    reviewed: z
      .object({
        draft: z.string().max(100000),
        revision: z.number().int(),
        candidates: z.array(name),
      })
      .optional(),
    source: z.enum(["manual", "assistant", "gemini"]),
    lines: z.array(line).min(1).max(80),
    original: z.unknown().optional(),
  })
  .strict();
const operation = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("discard") }).strict(),
  z
    .object({ kind: z.literal("consume"), quantity: positive.nullable() })
    .strict(),
  z
    .object({
      kind: z.literal("resolve"),
      adjust: positive.optional(),
      quantity: positive,
      unit: name,
    })
    .strict(),
  z.object({ kind: z.literal("move"), location: name }).strict(),
  z
    .object({
      kind: z.literal("split"),
      quantity: positive,
      location: name,
      label: text,
      newId: key,
    })
    .strict(),
]);
const fields = {
  name,
  category,
  unit: name,
  policy: z.enum(["weekly", "reserve", "manual"]),
  reserve: amount,
  shopping: amount,
  shoppingUnit: name.optional(),
  requestedCode: text.optional(),
  consume: consume.optional(),
  prep: key.nullable().optional(),
  mealsPerUnit: amount.optional(),
};
const meta = z
  .object({
    label: text,
    location: name,
    tags,
    expires: date.optional(),
    prepared: z.boolean().optional(),
    mealEstimate: amount.optional(),
    retail,
  })
  .strict();
const command = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("target"),
      target: z
        .object({
          category,
          mode: z.enum(["stock", "meals", "off"]),
          quantity: amount,
          unit: name.optional(),
          rate: positive.optional(),
          except: z.array(key).max(1000),
        })
        .strict(),
    })
    .strict(),
  z.object({ kind: z.literal("purchase"), receipt }).strict(),
  z
    .object({ kind: z.literal("batch"), item: key, batch: key, op: operation })
    .strict(),
  z
    .object({
      kind: z.literal("process"),
      verified: z.string().max(100000).optional(),
      source: key,
      batch: key,
      target: key,
      used: positive,
      waste: amount,
      outputs: z
        .array(
          z
            .object({
              quantity: positive,
              location: name,
              label: text,
              expires: date.optional(),
            })
            .strict(),
        )
        .min(1)
        .max(60),
    })
    .strict(),
  z
    .object({ kind: z.literal("details"), item: key, batch: key, meta })
    .strict(),
  z
    .object({
      kind: z.literal("settings"),
      item: key,
      fields: z.object(fields).strict(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("create"),
      item: key,
      fields: z.object(fields).strict(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("plan"),
      plannedMeals: amount.int(),
      plannedSoups: amount.int(),
      nextShop: name.refine(validDate),
    })
    .strict(),
]);
export function execute(s: State, raw: unknown): State {
  const c = command.parse(raw);
  let result: State;
  switch (c.kind) {
    case "target":
      result = targetEdit(c.target as Target)(s);
      break;
    case "purchase": {
      for (const l of c.receipt.lines) {
        assert(!s.purchases.some((p) => p.lines.some((x) => x.id === l.id)));
        if (l.unitPrice !== undefined) assert(l.basis && l.basisUnit);
        if (l.pending)
          assert(
            l.pending === l.itemId || s.items.some((i) => i.id === l.pending),
          );
      }
      result = recordPurchase(
        s,
        c.receipt as Parameters<typeof recordPurchase>[1],
      );
      break;
    }
    case "batch":
      result = changeBatch(
        s,
        c.item,
        c.batch,
        c.op as Parameters<typeof changeBatch>[3],
      );
      break;
    case "process":
      result = processStock(
        s,
        s.revision,
        c.source,
        c.batch,
        c.target,
        c.used,
        c.waste,
        c.outputs as Parameters<typeof processStock>[7],
        c.verified,
      );
      break;
    case "details":
      result = editItem(c.item, "Updated batch", (i) => {
        const b = i.batches.find((x) => x.id === c.batch);
        assert(b);
        if (b.code && c.meta.retail)
          assert(
            retailKey(b.retail) === retailKey(c.meta.retail),
            "Check barcode variant",
          );
        if (b.expires && (b.parent || b.expires < today()))
          assert(c.meta.expires && c.meta.expires <= b.expires);
        Object.assign(b, { mealEstimate: undefined, ...c.meta });
      })(s);
      break;
    case "plan": {
      const { kind, ...plan } = c;
      result = {
        ...s,
        ...plan,
        revision: s.revision + 1,
        history: [
          ...s.history,
          { date: today(), id: id(), description: "Updated meal plan" },
        ],
      };
      break;
    }
    default: {
      const f = c.fields;
      validateAction(f.consume, f.unit);
      if (f.prep)
        assert(
          f.prep === c.item || s.items.some((i) => i.id === f.prep),
          "Check preparation output",
        );
      assert(knownUnit(f.unit), "Review legacy unit");
      if (f.requestedCode)
        assert(
          s.products?.some(
            (p) => p.code === f.requestedCode && p.itemId === c.item,
          ),
        );
      if (c.kind === "create") {
        assert(
          !s.items.some(
            (i) =>
              i.id === c.item || i.name.toLowerCase() === f.name.toLowerCase(),
          ),
        );
        result = {
          ...s,
          revision: s.revision + 1,
          items: [
            ...s.items,
            { ...f, id: c.item, batches: [] } as State["items"][number],
          ],
          history: [
            ...s.history,
            { id: id(), date: today(), description: "Added " + f.name },
          ],
        };
      } else
        result = editItem(c.item, "Updated list or settings", (i) => {
          assert(i.name === f.name);
          if (i.unit !== f.unit)
            assert(
              !i.batches.length &&
                !i.shopping &&
                !i.reserve &&
                !s.products?.some((p) => p.itemId === i.id),
            );
          Object.assign(i, {
            prep: undefined,
            consume: undefined,
            requestedCode: undefined,
            shoppingUnit: undefined,
            mealsPerUnit: undefined,
            ...f,
          });
        })(s);
    }
  }
  const batches = result.items.flatMap((i) => i.batches);
  assert(new Set(batches.map((b) => b.id)).size === batches.length);
  for (const i of result.items)
    for (const b of i.batches) {
      if (b.quantity !== null) {
        amount.parse(b.quantity);
        if (unit(i.unit) === "pack") assert(Number.isSafeInteger(b.quantity));
      }
      if (b.cost !== undefined) assert(Number.isFinite(b.cost) && b.cost >= 0);
    }
  return result;
}
