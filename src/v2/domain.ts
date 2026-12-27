export const categories = [
  "Vegetables",
  "Fruits",
  "Meat & Seafood",
  "Dairy & Eggs",
  "Frozen Entrées & Prepared Meals",
  "Frozen Breakfast",
  "Breakfast",
  "Noodles & Dry Staples",
  "Canned & Preserved Foods",
  "Seasonings & Sauces",
  "Beverages",
  "Snacks & Treats",
  "Household",
  "Dog Supplies",
  "Other",
] as const;
export type Category = (typeof categories)[number];
export type Policy = "weekly" | "reserve" | "manual";
// Printed contents of one retail unit. Never a yield or a stock conversion.
export type Retail = { brand?: string; size?: number; unit?: string };
export type Product = {
  retail?: Retail;
  code: string;
  variant: string;
  itemId: string;
  size?: number;
  aliases: { store: string; text: string }[];
};
export type Batch = {
  retail?: Retail;
  packageLabel?: string;
  prepared?: boolean;
  lineId?: string;
  pending?: string;
  code?: string;
  parent?: string;
  cost?: number;
  currency?: string;
  id: string;
  quantity: number | null;
  location: string;
  label: string;
  expires?: string;
  bought?: string;
  purchaseId?: string;
  tags: string[];
  legacy?: unknown;
  mealEstimate?: number;
};
export type Item = {
  setupDate?: string;
  prep?: string | null; // absent learns from history, null means skip, id selects output
  consume?: Consume;
  requestedCode?: string;
  id: string;
  name: string;
  category: Category;
  unit: string;
  policy: Policy;
  reserve: number;
  mealsPerUnit?: number;
  batches: Batch[];
  shopping: number;
  shoppingUnit?: string;
  notes?: string;
  legacy?: unknown;
};
export type PurchaseLine = {
  retail?: Retail;
  consume?: Consume;
  prepared?: boolean;
  code?: string;
  variant?: string;
  alias?: string;
  pending?: string;
  currency?: string;
  basis?: number;
  basisUnit?: string;
  unitPrice?: number;
  discount?: number;
  uncertain?: boolean;
  id: string;
  itemId: string;
  name: string;
  category: Category;
  purchased: number;
  purchaseUnit: string;
  packsPerBag?: number;
  totalPrice?: number;
  inventoryQuantity: number | null;
  inventoryUnit: string;
  location: string;
  label: string;
  expires?: string;
  tags: string[];
};
export type Purchase = {
  original?: unknown;
  id: string;
  store: string;
  date: string;
  receiptRef?: string;
  subtotal?: number;
  tax?: number;
  discount?: number;
  total?: number;
  reviewed?: { draft: string; revision: number; candidates: string[] };
  source: "manual" | "demo" | "gemini" | "assistant";
  lines: PurchaseLine[];
};
export type History = { id: string; date: string; description: string };
export type Target = {
  category: Category;
  mode: "stock" | "meals" | "off";
  quantity: number;
  unit?: string;
  rate?: number;
  except: string[];
};
export type State = {
  targets?: Target[];
  stockReviews?: Record<string, { approved: string[]; baseline: string }>;
  products?: Product[];
  events?: Record<string, unknown>[];
  revision: number;
  items: Item[];
  purchases: Purchase[];
  history: History[];
  plannedMeals: number;
  plannedSoups: number;
  nextShop: string;
};
export const id = () => crypto.randomUUID();
// Calendar dates stay date-only. Only instants need time zone conversion.
const calendar = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Toronto",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export const householdDate = (instant: Date) => calendar.format(instant);
export const today = () => householdDate(new Date());
export const normal = (s: string) => s.trim().toLowerCase();
const aliases: Record<string, string> = {
  pc: "pcs",
  piece: "pcs",
  pieces: "pcs",
  each: "pcs",
  ea: "pcs",
  count: "pcs",
  lbs: "lb",
  pounds: "lb",
  grams: "g",
  kilograms: "kg",
  litres: "l",
  liters: "l",
  millilitres: "ml",
  milliliters: "ml",
  cans: "can",
  portions: "portion",
  packs: "pack",
  bags: "bag",
  heads: "head",
  bunches: "bunch",
  bottles: "bottle",
  cartons: "carton",
};
export const unit = (s: string) =>
  Object.hasOwn(aliases, normal(s)) ? aliases[normal(s)] : normal(s);
export const groups = {
  Count: ["pcs", "portion", "head", "bunch", "slice", "dozen"],
  Packaging: [
    "pack",
    "bag",
    "tray",
    "carton",
    "bottle",
    "can",
    "box",
    "jar",
    "roll",
    "package",
    "tub",
    "case",
    "pouch",
  ],
  Mass: ["g", "kg", "lb", "oz"],
  Volume: ["ml", "l"],
};
export const knownUnit = (u: string) =>
  Object.values(groups).some((list) => list.includes(unit(u)));
const factors: Record<string, [string, number]> = {
  g: ["weight", 1],
  kg: ["weight", 1000],
  lb: ["weight", 453.59237],
  oz: ["weight", 28.349523125],
  ml: ["volume", 1],
  l: ["volume", 1000],
};
export function convert(n: number, from: string, to: string): number | null {
  if (!Number.isFinite(n) || n < 0) return null;
  const a = unit(from),
    b = unit(to);
  if (a === b && a) return n;
  if (!Object.hasOwn(factors, a) || !Object.hasOwn(factors, b)) return null;
  const f = factors[a],
    t = factors[b];
  return f && t && f[0] === t[0] ? (n * f[1]) / t[1] : null;
}
// Read v1 contents without reinterpreting an existing v2 quantity or running migration.
export function batchRetail(b: Batch): Retail | undefined {
  if (b.retail !== undefined) return b.retail;
  const e = b.legacy as
    | {
        brand?: unknown;
        amount?: unknown;
        unit?: unknown;
        packageSize?: unknown;
        packageUnit?: unknown;
      }
    | undefined;
  if (!e || b.prepared) return;
  const brand = typeof e.brand === "string" ? e.brand.trim() : undefined;
  const size = e.packageSize ?? e.amount,
    u = e.packageSize !== undefined ? e.packageUnit : e.unit;
  if (
    typeof size === "number" &&
    Number.isFinite(size) &&
    size > 0 &&
    typeof u === "string" &&
    knownUnit(u)
  )
    return { brand, size, unit: unit(u) };
  if (brand) return { brand };
}
export function checkRetail(v?: Retail) {
  if (v === undefined) return;
  assert(
    v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      Object.keys(v).every((k) => ["brand", "size", "unit"].includes(k)) &&
      (v.brand === undefined ||
        (typeof v.brand === "string" && v.brand.length <= 100)) &&
      ((v.size === undefined && v.unit === undefined) ||
        (positive(v.size!) &&
          v.size! <= 1e8 &&
          typeof v.unit === "string" &&
          knownUnit(v.unit))),
    "Enter a positive retail size and its unit, or leave both blank.",
  );
}
export function retailSize(v?: Retail) {
  if (!v?.size || !v.unit) return "";
  for (const u of ["g", "ml"]) {
    const n = convert(v.size, v.unit, u);
    if (n !== null) return n + " " + u;
  }
  return v.size + " " + unit(v.unit);
}
export function retailKey(v?: Retail) {
  return JSON.stringify([normal(v?.brand || ""), retailSize(v)]);
}
export function categoryFromLegacy(c: string): Category {
  const m: Record<string, Category> = {
    vegetables: "Vegetables",
    fruits: "Fruits",
    produce: "Other",
    soup: "Other",
    noodles: "Noodles & Dry Staples",
    seasoning: "Seasonings & Sauces",
    pantry: "Other",
    frozen: "Other",
    snacks: "Snacks & Treats",
  };
  return (
    categories.find((x) => normal(x) === normal(c)) || m[normal(c)] || "Other"
  );
}
export function defaultPolicy(c: Category): Policy {
  return ["Vegetables", "Meat & Seafood", "Fruits"].includes(c)
    ? "weekly"
    : [
          "Dairy & Eggs",
          "Household",
          "Dog Supplies",
          "Noodles & Dry Staples",
          "Canned & Preserved Foods",
          "Seasonings & Sauces",
          "Frozen Entrées & Prepared Meals",
        ].includes(c)
      ? "reserve"
      : "manual";
}
export function usable(b: Batch, on: string) {
  return !b.expires || b.expires >= on;
}
export function portions(i: Item, on: string) {
  const ready = i.batches.filter(
    (b) => !b.pending && usable(b, on) && b.quantity !== null && b.quantity > 0,
  );
  const prepared = ready.filter((b) => b.prepared && i.unit !== "portion");
  const count = prepared.length;
  return {
    count,
    all: count > 0 && ready.length === count,
    amount: Number(prepared.reduce((a, b) => a + b.quantity!, 0).toFixed(6)),
    label: count + " portion" + (count === 1 ? "" : "s"),
  };
}
export function readiness(i: Item, on = today()) {
  const expired = i.batches.filter((b) => !usable(b, on)),
    pending = i.batches.filter((b) => b.pending && usable(b, on));
  const sum = (bs: Batch[]) =>
    Number(bs.reduce((a, b) => a + (b.quantity ?? 0), 0).toFixed(6)) +
    " " +
    i.unit;
  const unknown = i.batches.filter((b) => b.quantity === null).length;
  return [
    "Ready " + sum(i.batches.filter((b) => !b.pending && usable(b, on))),
    pending.length && "Prep " + sum(pending),
    expired.length && "Expired " + sum(expired),
    unknown && unknown + " unknown · check",
  ]
    .filter(Boolean)
    .join(" · ");
}
export function stock(item: Item, on?: string, excludeSoup = false) {
  let qty = 0,
    unknown = 0;
  for (const b of item.batches) {
    if (
      b.pending ||
      (on && !usable(b, on)) ||
      (excludeSoup && b.tags.includes("soup"))
    )
      continue;
    const n = b.quantity;
    if (n === null) unknown++;
    else qty += n;
  }
  return { quantity: qty, unknown };
}
export function coverage(items: Item[], category: Category, on: string) {
  let meals = 0,
    unknown = 0;
  for (const i of items.filter(
    (x) => x.category === category && x.policy === "weekly",
  )) {
    const before = meals;
    for (const b of i.batches) {
      if (b.pending || !usable(b, on) || b.tags.includes("soup")) continue;
      const q = b.quantity;
      if (q === null) {
        unknown++;
        continue;
      }
      if (!q) continue;
      if (b.mealEstimate !== undefined) meals += b.mealEstimate;
      else if (q === null || i.mealsPerUnit === undefined) unknown++;
      else meals += q * i.mealsPerUnit;
    }
    // Apply the reserve proportionally across batches with different estimates.
    const available = stock(i, on, true).quantity;
    if (i.reserve > 0 && available > 0)
      meals =
        before + (meals - before) * Math.max(0, 1 - i.reserve / available);
  }
  return { meals, unknown };
}
export function mealOnly(c: Category) {
  return [
    "Vegetables",
    "Meat & Seafood",
    "Breakfast",
    "Frozen Breakfast",
    "Frozen Entrées & Prepared Meals",
  ].includes(c);
}
export function targetEdit(target: Target): Edit {
  return (s) => {
    const { category, mode, quantity, unit: u, rate, except } = target;
    assert(
      categories.includes(category) &&
        ["meals", "stock", "off"].includes(mode) &&
        Number.isFinite(quantity) &&
        quantity >= 0 &&
        quantity <= 1e8,
      "Check category target",
    );
    assert(
      !except.some(
        (id) => !s.items.some((i) => i.id === id && i.category === category),
      ) && new Set(except).size === except.length,
      "Check category exceptions",
    );
    if (mode === "stock")
      assert(
        !mealOnly(category) &&
          u &&
          knownUnit(u) &&
          unit(u) === u &&
          rate === undefined,
        "Choose a compatible stock unit",
      );
    if (mode === "meals" && rate !== undefined)
      assert(
        positive(rate) && rate <= 1e8 && u && knownUnit(u) && unit(u) === u,
        "Check meals per unit",
      );
    const targets = (s.targets ?? []).filter((t) => t.category !== category);
    targets.push({ ...target, mode: quantity > 0 ? mode : "off" });
    return {
      ...s,
      targets,
      revision: s.revision + 1,
      history: [
        ...s.history,
        {
          id: id(),
          date: today(),
          description: "Updated category target · " + category,
        },
      ],
    };
  };
}
export function participates(i: Item, t: Target) {
  return (
    i.category === t.category &&
    !t.except.includes(i.id) &&
    t.mode !== "off" &&
    (t.mode === "meals" || convert(1, i.unit, t.unit!) !== null)
  );
}
export function sharedCoverage(s: State, t: Target, on: string) {
  const cutoff = s.nextShop > on ? s.nextShop : on;
  const members = s.items.filter((i) => participates(i, t));
  let amount = 0,
    unknown = 0,
    expiring = 0;
  const pending = s.items.some((i) =>
    i.batches.some(
      (b) =>
        b.pending && members.some((m) => m.id === b.pending) && usable(b, on),
    ),
  );
  for (const i of members)
    for (const b of i.batches) {
      if (
        b.pending ||
        b.tags.includes("soup") ||
        !usable(b, on) ||
        b.quantity === 0
      )
        continue;
      if (!usable(b, cutoff)) {
        expiring++;
        continue;
      }
      if (b.quantity === null) {
        unknown++;
        continue;
      }
      const base = t.unit ? convert(b.quantity, i.unit, t.unit) : null;
      if (t.mode === "stock" && base !== null) amount += base;
      else if (b.mealEstimate !== undefined) amount += b.mealEstimate;
      else if (i.mealsPerUnit !== undefined)
        amount += b.quantity * i.mealsPerUnit;
      else if (t.rate && base !== null) amount += base * t.rate;
      else unknown++;
    }
  return {
    target: t,
    members,
    amount,
    unknown,
    expiring,
    pending,
    gap: Math.max(0, t.quantity - amount),
  };
}
export function recommendations(s: State, on: string) {
  const targets = s.targets ?? [];
  const shared = targets
    .filter((t) => t.mode !== "off")
    .map((t) => sharedCoverage(s, t, on));
  const own = s.items.filter((i) => !targets.some((t) => participates(i, t)));
  const weeklyItems = own.filter(
    (i) => !targets.some((t) => t.category === i.category),
  );
  const waiting = new Set(
    s.items.flatMap((i) =>
      i.batches
        .filter((b) => b.pending && usable(b, on))
        .flatMap((b) => [i.id, b.pending]),
    ),
  );
  const weekly = Array.from(
    new Set(
      weeklyItems.filter((i) => i.policy === "weekly").map((i) => i.category),
    ),
  ).map((category) => {
    const v = coverage(weeklyItems, category, on);
    return {
      category,
      ...v,
      pending: s.items.some(
        (i) => i.category === category && waiting.has(i.id),
      ),
      target: s.plannedMeals,
      gap: Math.max(0, s.plannedMeals - v.meals),
    };
  });
  const reserves = own
    .filter((i) => !waiting.has(i.id) && i.policy !== "manual" && i.reserve > 0)
    .map((i) => ({ item: i, ...stock(i, on, true) }))
    .filter((x) => x.quantity < x.item.reserve)
    .map((x) => ({ ...x, gap: Math.max(0, x.item.reserve - x.quantity) }));
  const soups = s.items.flatMap((i) =>
    i.batches
      .filter((b) => !b.pending && b.tags.includes("soup") && usable(b, on))
      .map((b) => ({ item: i, batch: b })),
  );
  return {
    weekly,
    shared,
    reserves,
    soups,
    expiring: s.items.flatMap((i) =>
      i.batches
        .filter((b) => b.expires && b.expires <= s.nextShop)
        .map((b) => ({ item: i, batch: b })),
    ),
  };
}
function assert(ok: unknown, msg: string): asserts ok {
  if (!ok) throw Error(msg);
}
function positive(n: number) {
  return Number.isFinite(n) && n > 0;
}
function slug(s: string) {
  return normal(s).replace(/\s+/g, " ");
}
export function purchaseFingerprint(p: Purchase) {
  const ref = p.receiptRef?.trim();
  if (ref) return JSON.stringify([slug(p.store), ref.toLowerCase()]);
  return JSON.stringify([
    slug(p.store),
    p.date,
    p.lines
      .map((l) => [
        slug(l.name),
        l.purchased,
        unit(l.purchaseUnit),
        l.packsPerBag ?? null,
        l.code ? barcode(l.code) : null,
        l.totalPrice ?? null,
      ])
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  ]);
}
export function validDate(d: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(d) &&
    Number.isFinite(Date.parse(d)) &&
    new Date(d).toISOString().slice(0, 10) === d
  );
}
export function validatePurchase(p: Purchase, s: State) {
  assert(
    (p.receiptRef === undefined || typeof p.receiptRef === "string") &&
      p.id?.trim() &&
      validDate(p.date),
    "Check purchase date and identifier.",
  );
  assert(
    p.store.trim() && /^\d{4}-\d{2}-\d{2}$/.test(p.date),
    "Enter a store and purchase date.",
  );
  const ref = (p.original as Purchase | undefined)?.receiptRef;
  if (typeof ref === "string" && ref.trim())
    assert(ref === p.receiptRef, "Preserve the printed receipt reference.");
  assert(p.lines.length, "Add at least one item.");
  assert(
    !s.purchases.some(
      (x) =>
        x.id === p.id ||
        purchaseFingerprint(x) === purchaseFingerprint(p) ||
        (!((x.receiptRef || "").trim() && (p.receiptRef || "").trim()) &&
          purchaseFingerprint({ ...x, receiptRef: undefined }) ===
            purchaseFingerprint({ ...p, receiptRef: undefined })),
    ),
    "Possible duplicate purchase. Review the purchase history before adding it again.",
  );
  assert(
    new Set(p.lines.map((l) => l.id)).size === p.lines.length,
    "Duplicate line identifier.",
  );
  for (const l of p.lines) {
    assert(
      l.id?.trim() &&
        l.itemId?.trim() &&
        l.inventoryUnit?.trim() &&
        categories.includes(l.category) &&
        (l.expires === undefined ||
          (typeof l.expires === "string" &&
            (!l.expires || validDate(l.expires)))) &&
        Array.isArray(l.tags) &&
        l.tags.every((t) => typeof t === "string") &&
        typeof l.label === "string" &&
        typeof l.location === "string",
      "Check identifiers, category, unit and batch details.",
    );
    assert(
      !s.items.some((i) => i.batches.some((b) => b.id === l.id)),
      "Batch ID already used.",
    );
    assert(
      l.name.trim() && positive(l.purchased) && l.purchaseUnit.trim(),
      "Each line needs a name and positive purchase quantity.",
    );
    for (const field of [l.alias, l.variant, l.code, l.basisUnit, l.currency])
      assert(
        field === undefined || typeof field === "string",
        "Check product and price details",
      );
    checkRetail(l.retail);
    validateAction(l.consume, l.inventoryUnit);
    assert(
      l.prepared === undefined || typeof l.prepared === "boolean",
      "Check prepared status",
    );
    assert(
      knownUnit(l.purchaseUnit) &&
        knownUnit(l.inventoryUnit) &&
        (!l.basisUnit || knownUnit(l.basisUnit)),
      "Review unfamiliar units before recording",
    );
    checkPrice(l);
    assert(
      !l.pending ||
        l.pending === l.itemId ||
        s.items.some((i) => i.id === l.pending),
      "Choose processing destination",
    );
    if (unit(l.inventoryUnit) === "pack" || l.packsPerBag !== undefined) {
      assert(
        l.inventoryQuantity === null ||
          Number.isSafeInteger(l.inventoryQuantity),
        "Enter whole individual packs.",
      );
      if (unit(l.purchaseUnit) === "bag")
        assert(
          Number.isSafeInteger(l.purchased),
          "Enter a whole number of bags.",
        );
    }
    if (l.packsPerBag !== undefined) {
      assert(
        ["pcs", "pack"].includes(unit(l.inventoryUnit)) &&
          unit(l.purchaseUnit) === "bag" &&
          Number.isSafeInteger(l.packsPerBag) &&
          l.packsPerBag > 0 &&
          l.inventoryQuantity === l.purchased * l.packsPerBag,
        "Check the bag size and total pack count.",
      );
    }
    assert(
      l.totalPrice === undefined ||
        (Number.isFinite(l.totalPrice) && l.totalPrice >= 0),
      "Price must be nonnegative.",
    );
    assert(
      l.inventoryQuantity === null ||
        (positive(l.inventoryQuantity) && l.inventoryUnit.trim()),
      "Inventory needs a positive quantity or explicitly unknown.",
    );
    const existing = s.items.find((i) => i.id === l.itemId);
    if (existing && l.inventoryQuantity !== null)
      assert(
        convert(l.inventoryQuantity, l.inventoryUnit, existing.unit) !== null,
        "Inventory units do not match " +
          existing.name +
          ". Choose a compatible unit or leave the quantity unknown.",
      );
  }
}
export function receiptKey(p: Purchase) {
  return JSON.stringify({ ...p, reviewed: undefined }, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
}
export function receiptIssues(s: State, p: Purchase) {
  const shape = (r: Purchase) =>
    r.lines
      .map((l) =>
        JSON.stringify([
          slug(l.name),
          l.purchased,
          unit(l.purchaseUnit),
          l.packsPerBag ?? null,
        ]),
      )
      .sort()
      .join("|");
  const key = shape(p);
  const rows = s.purchases.filter(
    (x) =>
      slug(x.store) === slug(p.store) &&
      Math.abs(Date.parse(x.date) - Date.parse(p.date)) <= 7 * 86400000 &&
      shape(x) === key,
  );
  const sum = p.lines.reduce((n, l) => n + (l.totalPrice ?? 0), 0);
  const missing = p.lines.some((l) => l.totalPrice === undefined);
  const mismatch =
    [p.tax, p.discount, p.total, p.subtotal].some((x) => x !== undefined) &&
    (missing ||
      new Set(p.lines.map((l) => l.currency)).size > 1 ||
      (p.subtotal !== undefined && Math.abs(sum - p.subtotal) > 0.005) ||
      p.total === undefined ||
      Math.abs(sum + (p.tax ?? 0) - (p.discount ?? 0) - p.total) > 0.005);
  return {
    rows,
    mismatch,
    candidates: [...rows.map((x) => x.id), ...(mismatch ? ["!totals"] : [])],
  };
}
export function recordPurchase(s: State, p: Purchase): State {
  validatePurchase(p, s);
  for (const v of [p.total, p.subtotal, p.tax, p.discount])
    assert(
      v === undefined || (Number.isFinite(v) && v >= 0),
      "Invalid receipt amounts",
    );
  const { candidates } = receiptIssues(s, p);
  if (candidates.length)
    assert(
      p.reviewed?.revision === s.revision &&
        p.reviewed.draft === receiptKey(p) &&
        JSON.stringify(p.reviewed.candidates) === JSON.stringify(candidates),
      "Review possible duplicate or receipt totals before saving.",
    );
  const out = structuredClone(s);
  for (const l of p.lines) {
    let item = out.items.find((i) => i.id === l.itemId);
    if (item)
      assert(slug(item.name) === slug(l.name), "Item name and ID disagree.");
    if (!item) {
      assert(
        !out.items.some((i) => slug(i.name) === slug(l.name)),
        "Match the existing item: " + l.name,
      );
      item = {
        id: l.itemId,
        name: l.name.trim(),
        category: l.category,
        unit: unit(l.inventoryUnit || l.purchaseUnit),
        consume: l.consume ?? suggestAction(l.category, l.inventoryUnit),
        policy: defaultPolicy(l.category),
        reserve: 0,
        shopping: 0,
        batches: [],
      };
      out.items.push(item);
    }
    const n =
      l.inventoryQuantity === null
        ? null
        : convert(l.inventoryQuantity, l.inventoryUnit, item.unit);
    assert(
      l.inventoryQuantity === null || n !== null,
      "Incompatible inventory unit.",
    );
    const code = l.code ? barcode(l.code) : undefined;
    let retail = l.retail;
    if (code) {
      const list = (out.products ??= []);
      let product = list.find((x) => x.code === code);
      if (!product) {
        assert(l.variant?.trim(), "Name the product variant");
        product = {
          code,
          itemId: item.id,
          variant: l.variant,
          size: l.packsPerBag,
          aliases: [],
        };
        list.push(product);
      }
      assert(
        (!l.variant || product.variant === l.variant) &&
          product.itemId === item.id &&
          (!product.size || !l.packsPerBag || product.size === l.packsPerBag),
        "Check variant or package size",
      );
      if (product.retail && retail) {
        assert(
          !retailSize(product.retail) ||
            !retailSize(retail) ||
            retailSize(product.retail) === retailSize(retail),
          "Check barcode size",
        );
        assert(
          !product.retail.brand ||
            !retail.brand ||
            normal(product.retail.brand) === normal(retail.brand),
          "Check barcode brand",
        );
      }
      if (retail || product.retail) {
        retail = {
          ...(retail?.size ? retail : product.retail),
          brand: retail?.brand || product.retail?.brand,
        };
        product.retail = retail;
      }
      product.size ??= l.packsPerBag;
      if (l.alias?.trim()) {
        const store = normal(p.store),
          text = normal(l.alias);
        assert(
          !list.some(
            (x) =>
              x !== product &&
              x.aliases.some((a) => a.store === store && a.text === text),
          ),
          "Alias belongs to another variant",
        );
        product.aliases.push({ store, text });
      }
    }
    item.batches.push({
      retail,
      code,
      prepared: !l.pending && l.prepared === true,
      lineId: l.id,
      pending: l.pending || undefined,
      cost: n
        ? l.totalPrice === undefined
          ? undefined
          : l.totalPrice / n
        : undefined,
      currency: l.currency,
      id: l.id,
      quantity: n,
      location: l.location || "Unassigned",
      label: l.label || (l.packsPerBag ? l.packsPerBag + "-pack bags" : ""),
      expires: l.expires,
      bought: p.date,
      purchaseId: p.id,
      tags: l.tags,
    });
    if (
      (!item.requestedCode || item.requestedCode === code) &&
      item.shopping > 0 &&
      n !== null
    ) {
      const purchasedForList = convert(
        n,
        item.unit,
        item.shoppingUnit || item.unit,
      );
      if (purchasedForList !== null)
        item.shopping = Math.max(0, item.shopping - purchasedForList);
      if (!item.shopping) delete item.requestedCode;
    }
  }
  const recorded = structuredClone(p);
  for (const l of recorded.lines) {
    if (l.code) {
      const sku = out.products?.find((x) => x.code === barcode(l.code!));
      if (sku?.retail) l.retail = structuredClone(sku.retail);
    }
  }
  out.purchases.push(recorded);
  out.history.push({
    id: p.id,
    date: p.date,
    description:
      "Recorded " +
      p.lines.length +
      " item(s) from " +
      p.store +
      (p.source === "demo" ? " · sample" : "") +
      (candidates.length ? " · reviewed " + candidates.join(", ") : ""),
  });
  out.revision++;
  return out;
}
// Single-item edits never mutate other items or earlier log entries.
export function copyForItem(s: State, key: string): State {
  return {
    ...s,
    items: s.items.map((i) => (i.id === key ? structuredClone(i) : i)),
    history: s.history.slice(),
    ...(s.events ? { events: s.events.slice() } : {}),
  };
}
export function changeBatch(
  s: State,
  itemId: string,
  batchId: string,
  op:
    | { kind: "discard" }
    | { kind: "consume"; quantity: number | null }
    | {
        kind: "split";
        quantity: number;
        label: string;
        location: string;
        newId: string;
      }
    | { kind: "move"; location: string }
    | { kind: "resolve"; adjust?: number; quantity: number; unit: string },
): State {
  const out = copyForItem(s, itemId),
    i = out.items.find((i) => i.id === itemId);
  assert(i, "Item not found");
  const b = i.batches.find((b) => b.id === batchId);
  assert(b, "Batch no longer exists.");
  (out.events ??= []).push({
    date: today(),
    itemId,
    batchId,
    stockUnit: i.unit,
    before: structuredClone(b),
    op,
  });
  if (op.kind === "resolve" && b.lineId) {
    const line = out.purchases
      .find((p) => p.id === b.purchaseId)
      ?.lines.find((l) => l.id === b.lineId);
    const n = convert(op.quantity, op.unit, i.unit);
    if (line?.totalPrice !== undefined && n) b.cost = line.totalPrice / n;
  }
  if (op.kind === "discard") i.batches = i.batches.filter((x) => x.id !== b.id);
  if (op.kind === "consume") {
    assert(usable(b, today()), "Expired batch. Discard separately.");
    assert(
      !b.pending && b.quantity !== null,
      "Resolve or prepare this batch first.",
    );
    if (op.quantity === null) {
      i.batches = i.batches.filter((x) => x.id !== b.id);
    } else {
      assert(
        b.quantity !== null &&
          positive(op.quantity) &&
          op.quantity <= b.quantity,
        "Choose an amount within the remaining batch.",
      );
      if (op.quantity === b.quantity)
        i.batches = i.batches.filter((x) => x.id !== b.id);
      else {
        if (b.mealEstimate !== undefined)
          b.mealEstimate *= 1 - op.quantity / b.quantity;
        b.quantity -= op.quantity;
      }
    }
  }
  if (op.kind === "split") {
    assert(
      op.newId &&
        op.location.trim() &&
        !i.batches.some((x) => x.id === op.newId),
      "Check new location and ID.",
    );
    assert(
      b.quantity !== null && positive(op.quantity) && op.quantity < b.quantity,
      "Split an amount smaller than the batch.",
    );
    const old = b.quantity;
    const sourceRetail = batchRetail(b);
    if (sourceRetail) b.retail = sourceRetail;
    b.prepared = !b.pending;
    const newBatch = {
      ...b,
      id: op.newId,
      quantity: op.quantity,
      label: op.label,
      location: op.location,
    };
    if (b.mealEstimate !== undefined) {
      newBatch.mealEstimate = (b.mealEstimate * op.quantity) / old;
      b.mealEstimate -= newBatch.mealEstimate;
    }
    b.quantity -= op.quantity;
    i.batches.push(newBatch);
  }
  if (op.kind === "move") {
    assert(op.location.trim(), "Choose a location.");
    b.location = op.location;
  }
  if (op.kind === "resolve") {
    const n = convert(op.quantity, op.unit, i.unit);
    assert(
      b.quantity === null &&
        n !== null &&
        (positive(n) || (n === 0 && !!i.setupDate && !!b.legacy)),
      "Choose a positive quantity in the item's unit.",
    );
    if (op.adjust !== undefined) {
      const q = convert(n, i.unit, i.shoppingUnit || i.unit);
      assert(
        q !== null &&
          op.adjust > 0 &&
          op.adjust === Math.min(i.shopping, q) &&
          (!i.requestedCode || i.requestedCode === b.code),
        "Shopping list changed. Review again.",
      );
      i.shopping -= op.adjust;
      if (!i.shopping) delete i.requestedCode;
    }
    b.quantity = n;
  }
  out.revision++;
  out.history.push({
    id: id(),
    date: today(),
    description: [
      op.kind === "resolve" && op.adjust
        ? "Resolved · shopping reduced by " +
          op.adjust +
          " " +
          (i.shoppingUnit || i.unit)
        : op.kind,
      i.name,
      b.label,
      "quantity" in op ? (op.quantity ?? "all") : "",
      i.unit,
      "location" in op ? op.location : b.location,
    ].join(" "),
  });
  return out;
}
export function migrateLegacy(raw: any): Item {
  const category = categoryFromLegacy(raw.category || "Other");
  const entries = Array.isArray(raw.inventoryEntries)
    ? raw.inventoryEntries
    : undefined;
  const batches: (Batch & { unit: string })[] = entries?.length
    ? entries.map((e: any) => {
        // The legacy quantity is package count, and amount is per package;
        // do not treat package count as measured contents unless the unit is explicit.
        const hasAmount = Number.isFinite(e.amount) && e.amount > 0;
        const validCount =
          typeof e.quantity === "number" &&
          Number.isFinite(e.quantity) &&
          e.quantity >= 0;
        const oldUnit = unit(e.unit || raw.unit || "");

        return {
          id: e.id || id(),
          quantity: validCount
            ? hasAmount && e.unit
              ? e.quantity * e.amount
              : null
            : null,
          unit: oldUnit || "package",
          location: e.location || "Unassigned",
          label: e.label || "",
          expires: e.expiryDate || undefined,
          bought: e.dateBought || e.dateAdded || undefined,
          tags: [
            ...new Set<string>([
              ...(e.tags || []),
              ...(normal(raw.category || "") === "soup" ? ["soup"] : []),
            ]),
          ],
          legacy: structuredClone(e),
        };
      })
    : Number(raw.inventoryQuantity) > 0
      ? [
          {
            id: id(),
            quantity: null,
            unit: unit(raw.unit || "package"),
            location: raw.location || "Unassigned",
            label: "Legacy quantity needs review",
            tags: [],
            legacy: { quantity: raw.inventoryQuantity, unit: raw.unit },
          },
        ]
      : [];
  const chosen =
    practicalUnit(raw.name || "") ||
    unit(raw.inventoryUnit || "") ||
    batches.find((b) => b.quantity !== null)?.unit ||
    batches[0]?.unit ||
    unit(raw.unit || "package");
  for (const b of batches) {
    b.quantity =
      b.quantity === null ? null : convert(b.quantity, b.unit, chosen);
  }
  return {
    id: raw.id || id(),
    name: raw.name || "Unnamed item",
    category,
    consume: "manual",
    unit: chosen,
    policy: raw.restockPolicy === "essential" ? "reserve" : "manual",
    reserve: 0,
    shopping: Number(raw.shoppingQuantity) || 0,
    shoppingUnit: unit(raw.unit || "package"),
    notes: raw.notes,
    batches: batches.map(({ unit, ...batch }) => batch),
    legacy: structuredClone(raw),
  };
}
export function dryRun(rows: unknown[]) {
  const items = rows.map(migrateLegacy);
  return {
    version: 2,
    items,
    review: items
      .filter(
        (i) => i.category === "Other" || !knownUnit(i.unit) || stock(i).unknown,
      )
      .map((i) => i.name),
  };
}
export type Edit = (s: State) => State;
export function editItem(
  key: string,
  description: string,
  edit: (i: Item) => void,
): Edit {
  return (s) => {
    const out = copyForItem(s, key),
      item = out.items.find((i) => i.id === key);
    assert(item, "Missing item");
    edit(item);
    validateAction(item.consume, item.unit);
    assert(
      [
        item.reserve,
        item.shopping,
        item.mealsPerUnit ?? 0,
        ...item.batches.map((b) => b.mealEstimate ?? 0),
      ].every((x) => Number.isFinite(x) && x >= 0),
      "Enter non-negative amounts",
    );
    out.revision++;
    out.history.push({
      id: id(),
      date: today(),
      description: description + " · " + item.name,
    });
    return out;
  };
}
export function assistant(raw: string, s: State): Purchase {
  const p = JSON.parse(raw);
  assert(
    typeof p.id === "string" &&
      typeof p.store === "string" &&
      typeof p.date === "string" &&
      (!p.receiptRef || typeof p.receiptRef === "string") &&
      Array.isArray(p.lines) &&
      p.lines.length <= 80,
    "Expected a receipt with id, store, date and lines.",
  );
  const draft: Purchase = {
    ...p,
    reviewed: undefined,
    original: p,
    source: "assistant",
    lines: p.lines.map((l: PurchaseLine) => {
      assert(
        typeof l.name === "string" && typeof l.purchaseUnit === "string",
        "Expected a name and purchase unit",
      );
      const sku = l.code
        ? s.products?.find((x) => x.code === barcode(l.code!))
        : findAlias(s, p.store, l.name);
      const item = s.items.find((i) =>
        sku ? i.id === sku.itemId : normal(i.name) === normal(l.name),
      );
      // External ids are hints, never authority. Preserve the raw input separately.
      const incompatible =
        item &&
        (l.inventoryUnit
          ? convert(1, l.inventoryUnit, item.unit) === null
          : l.inventoryQuantity != null);
      const conflict =
        !!l.itemId &&
        s.items.some((i) => i.id === l.itemId) &&
        item?.id !== l.itemId;
      return {
        ...l,
        alias: l.alias || l.name,
        name: item?.name || l.name,
        ...(sku
          ? {
              code: sku.code,
              variant: sku.variant,
              retail: l.retail ?? sku.retail,
            }
          : {}),
        id: l.id || id(),
        itemId: item?.id || id(),
        inventoryUnit: incompatible
          ? item.unit
          : l.inventoryUnit || item?.unit || "",
        inventoryQuantity: incompatible ? null : (l.inventoryQuantity ?? null),
        uncertain: !!l.uncertain || conflict || !!incompatible,
        category: item?.category ?? l.category ?? "Other",
        label: l.label ?? "",
        location: l.location ?? "",
        tags: l.tags ?? [],
      };
    }),
  };
  validatePurchase(
    {
      ...draft,
      lines: draft.lines.map((l) =>
        l.uncertain
          ? {
              ...l,
              uncertain: false,
              unitPrice: undefined,
              discount: undefined,
            }
          : l,
      ),
    },
    s,
  );
  return draft;
}

// Explicit defaults for known items only. Never derive portions from weight.
export function practicalUnit(name: string) {
  switch (normal(name)) {
    case "soup bones":
    case "pork neck bones":
      return "portion";
    case "pork chops":
      return "pcs";
    case "instant noodles":
      return "pack";
    default:
      return "";
  }
}
export function upgradeSample(saved: State): State {
  const s = structuredClone(saved);
  for (const i of s.items) {
    const previous = i.unit;
    if (i.id === "bones" && previous !== "portion") {
      i.legacy = structuredClone(i);
      i.unit = "portion";
      i.reserve = 0;
      delete i.mealsPerUnit;
      if (i.shopping) i.shoppingUnit ??= previous;
    }
    i.consume ??= i.legacy ? "manual" : suggestAction(i.category, i.unit);
    i.batches = i.batches.map((old: Batch & { unit?: string }) => {
      const { unit: source = previous, ...batch } = old;
      if (source !== i.unit) {
        batch.legacy = structuredClone(old);
        batch.quantity =
          batch.quantity === null
            ? null
            : convert(batch.quantity, source, i.unit);
        if (batch.quantity === null) delete batch.mealEstimate;
      }
      if (batch.parent && !batch.pending) batch.prepared ??= true;
      return batch;
    });
  }
  return s;
}

// Only explicitly confirmed sizes are reusable. A total alone says nothing
// about how many packs were in each bag.
export function bagSizes(s: State, itemId: string, code?: string) {
  const recent = s.purchases
    .slice()
    .reverse()
    .flatMap((p) =>
      p.lines
        .filter(
          (l) =>
            l.itemId === itemId &&
            (!code || (l.code && barcode(l.code) === barcode(code))) &&
            l.packsPerBag !== undefined,
        )
        .map((l) => l.packsPerBag!),
    );
  return [...new Set([3, 4, 5, ...recent])].slice(0, 8);
}
export function bagCount(purchased: number, packsPerBag?: number) {
  return {
    purchased,
    purchaseUnit: "bag",
    packsPerBag,
    inventoryQuantity:
      packsPerBag === undefined ? null : purchased * packsPerBag,
  };
}
export function barcode(raw: string) {
  const n = raw.trim();
  assert(
    /^(?:\d{8}|\d{12}|\d{13})$/.test(n) &&
      !/^0+$/.test(n) &&
      [...n]
        .reverse()
        .reduce((sum, c, i) => sum + Number(c) * (i % 2 ? 3 : 1), 0) %
        10 ===
        0,
    "Check the UPC-A or EAN digits",
  );
  const code = n.length === 12 ? "0" + n : n;
  assert(!/^(02|2)/.test(code), "Local variable codes need manual review");
  return code;
}
export function findAlias(s: State, store: string, name: string) {
  return s.products?.find((p) =>
    p.aliases.some((a) => a.store === normal(store) && a.text === normal(name)),
  );
}
export function checkPrice(l: PurchaseLine) {
  assert(
    !l.uncertain,
    "Review uncertain receipt values and clear the review flag",
  );
  assert(
    !l.currency || /^[A-Z]{3}$/.test(l.currency),
    "Use a three-letter currency",
  );
  for (const n of [l.discount, l.unitPrice])
    assert(
      n === undefined || (Number.isFinite(n) && n >= 0),
      "Check price or discount",
    );
  if (l.unitPrice !== undefined) {
    assert(
      positive(l.basis!) && l.basisUnit?.trim(),
      "Enter the printed pricing basis",
    );
    const q = convert(l.purchased, l.purchaseUnit, l.basisUnit);
    if (q !== null && l.totalPrice !== undefined)
      assert(
        Math.abs(
          l.totalPrice + (l.discount ?? 0) - (q * l.unitPrice) / l.basis!,
        ) <= 0.010001,
        "Printed price and net total disagree",
      );
  }
}
export type Output = {
  quantity: number;
  location: string;
  label: string;
  expires?: string;
};
// Only a review of this exact proposal travels with the command. No conversion is learned.
export function yieldReview(
  s: State,
  source: string,
  batch: string,
  target: string,
  used: number,
  waste: number,
  outputs: Output[],
) {
  const i = s.items.find((x) => x.id === source),
    t = s.items.find((x) => x.id === target),
    b = i?.batches.find((x) => x.id === batch);
  if (!i || !t || !b || convert(1, t.unit, i.unit) !== null) return;
  const total = outputs.reduce((n, x) => n + x.quantity, 0);
  const counted = [...groups.Count, ...groups.Packaging].includes(unit(t.unit));
  const average = (used - waste) / total;
  const valid =
    positive(used) &&
    b.quantity !== null &&
    used <= b.quantity &&
    waste >= 0 &&
    waste < used &&
    positive(total) &&
    positive(average) &&
    outputs.every(
      (x) =>
        positive(x.quantity) &&
        x.quantity <= 1e8 &&
        (!counted || Number.isSafeInteger(x.quantity)),
    ) &&
    (!counted || Number.isSafeInteger(total));
  const proof = valid
    ? JSON.stringify([
        s.revision,
        source,
        batch,
        b.quantity,
        b.expires ?? "",
        b.label,
        b.location,
        i.unit,
        target,
        t.unit,
        used,
        waste,
        outputs.map((x) => [
          x.quantity,
          x.label.trim(),
          x.location.trim(),
          x.expires || b.expires || "",
        ]),
      ])
    : "";
  const grams = convert(average, i.unit, "g"),
    ml = convert(average, i.unit, "ml");
  const basis = grams !== null ? "g" : ml !== null ? "mL" : i.unit;
  const display = Number((grams ?? ml ?? average).toPrecision(5));
  const last = s.events
    ?.slice()
    .reverse()
    .find(
      (e) =>
        e.source === source &&
        e.target === target &&
        e.inputUnit === i.unit &&
        e.outputUnit === t.unit &&
        e.verifiedYield === true,
    );
  const prior = Number(last?.inputPerOutput);
  return {
    proof,
    average,
    summary: valid
      ? used +
        " " +
        i.unit +
        " " +
        i.name +
        (waste ? " less " + waste + " " + i.unit + " waste" : "") +
        " → " +
        total +
        " " +
        t.unit +
        " " +
        t.name +
        " (" +
        outputs.map((x) => x.quantity).join(" + ") +
        "). Average input ≈ " +
        display +
        " " +
        basis +
        " per " +
        (unit(t.unit) === "pcs" ? "piece" : t.unit) +
        "."
      : "Check input, waste and yield." +
        (counted ? " Enter whole counts." : ""),
    unusual:
      valid &&
      positive(prior) &&
      (average < prior * 0.5 || average > prior * 2),
  };
}
export function processStock(
  s: State,
  revision: number,
  source: string,
  batch: string,
  target: string,
  used: number,
  waste: number,
  outputs: Output[],
  verified?: string,
): State {
  assert(s.revision === revision, "Stock changed. Review again.");
  const out = structuredClone(s),
    i = out.items.find((x) => x.id === source),
    t = out.items.find((x) => x.id === target),
    b = i?.batches.find((x) => x.id === batch);
  assert(
    i &&
      t &&
      b &&
      b.quantity !== null &&
      positive(used) &&
      used <= b.quantity &&
      Number.isFinite(waste) &&
      waste >= 0 &&
      waste < used,
    "Check input and waste",
  );
  assert(usable(b, today()), "Expired batch. Discard separately.");
  const total = outputs.reduce((n, x) => n + x.quantity, 0);
  assert(
    positive(total) &&
      outputs.every(
        (x) =>
          positive(x.quantity) &&
          x.location.trim() &&
          (!x.expires ||
            (validDate(x.expires) && (!b.expires || x.expires <= b.expires))),
      ),
    "Check yield, locations and expiry",
  );
  const equivalent = convert(total, t.unit, i.unit);
  const review = yieldReview(s, source, batch, target, used, waste, outputs);
  if (review)
    assert(
      review.proof && verified === review.proof,
      "Check yield and verify the current quantities and batches.",
    );
  else
    assert(
      equivalent !== null && Math.abs(equivalent + waste - used) < 1e-8,
      "Reconcile output plus waste with input",
    );
  const before = structuredClone(b),
    made = outputs.map((x) => ({
      ...b,
      ...x,
      id: id(),
      expires: x.expires || b.expires,
      prepared: true,
      parent: b.id,
      pending: undefined,
      mealEstimate: undefined,
      code: i === t ? b.code : undefined,
      retail: i === t ? batchRetail(b) : undefined,
      cost: b.cost === undefined ? undefined : (b.cost * used) / total,
    }));
  if (used === b.quantity) i.batches = i.batches.filter((x) => x !== b);
  else {
    if (b.mealEstimate !== undefined) b.mealEstimate *= 1 - used / b.quantity;
    b.quantity -= used;
  }
  t.batches.push(...made);
  const event = {
    id: id(),
    date: today(),
    description:
      "Processed " +
      used +
      " " +
      i.unit +
      " " +
      i.name +
      " → " +
      total +
      " " +
      t.unit +
      " " +
      t.name +
      (review ? " · Yield verified" : ""),
  };
  out.history.push(event);
  (out.events ??= []).push({
    ...event,
    source,
    target,
    before,
    used,
    waste,
    ...(review
      ? {
          verifiedYield: true,
          inputUnit: i.unit,
          outputUnit: t.unit,
          inputPerOutput: review.average,
          verified,
        }
      : {}),
    made: structuredClone(made),
  });
  out.revision++;
  return out;
}

export type Consume = "manual" | "whole" | number;
export function suggestAction(category: Category, u: string): Consume {
  const canonical = unit(u);
  if (["pack", "portion", "can", "bottle"].includes(canonical)) return 1;
  if (category === "Meat & Seafood") return "whole";
  return canonical === "pcs" ? 1 : "manual";
}
export function validateAction(action: Consume | undefined, u: string) {
  assert(
    action === undefined ||
      action === "manual" ||
      action === "whole" ||
      (typeof action === "number" &&
        positive(action) &&
        (unit(u) !== "pack" || Number.isInteger(action))),
    "Choose a positive default amount in the item's unit.",
  );
}
export function shortcut(i: Item, b: Batch) {
  if (b.pending || !b.quantity || !usable(b, today())) return;
  const action = i.consume ?? suggestAction(i.category, i.unit);
  if (action === "manual") return;
  if (action === "whole")
    return b.prepared
      ? {
          quantity: b.quantity,
          text: "Use portion · " + b.quantity + " " + i.unit,
        }
      : undefined;
  if (action <= b.quantity)
    return {
      quantity: action,
      text:
        "Use " +
        action +
        " " +
        (i.unit === "pcs" && action === 1 ? "pc" : i.unit),
    };
}
export function consumeSelected(i: Item, b: Batch): Edit {
  return (s) => {
    const current = s.items.find((x) => x.id === i.id),
      batch = current?.batches.find((x) => x.id === b.id);
    const choice = current && batch && shortcut(current, batch);
    assert(
      choice &&
        current &&
        batch &&
        current.unit === i.unit &&
        choice.text === shortcut(i, b)?.text &&
        JSON.stringify(batch) === JSON.stringify(b),
      "Batch or setting changed. Review before consuming.",
    );
    return changeBatch(s, i.id, b.id, {
      kind: "consume",
      quantity: choice.quantity,
    });
  };
}
export function ordered(i: Item) {
  const rank = (b: Batch) =>
    b.pending || b.quantity === null || !usable(b, today())
      ? 2
      : b.tags.includes("soup")
        ? 1
        : 0;
  return [...i.batches].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.expires || "9999").localeCompare(b.expires || "9999") ||
      Number(/freezer/i.test(a.location)) - Number(/freezer/i.test(b.location)),
  );
}
