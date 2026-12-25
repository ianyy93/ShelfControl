import {
  categories,
  checkRetail,
  convert,
  groups,
  knownUnit,
  today,
  unit,
  type Item,
  type State,
  type Category,
  type Retail,
} from "./domain";
import { readStock } from "./privateStock";

type Evidence = {
  quantity?: number;
  amount?: number;
  unit?: string;
  brand?: string;
  packageSize?: number;
  packageUnit?: string;
  isOpened?: boolean;
  openedDate?: string;
  label?: string;
};
type Original = {
  inventoryEntries: Evidence[];
  inventoryQuantity?: number;
  unprocessedQuantity?: number;
  priceHistory: unknown[];
  activityHistory: unknown[];
  category?: string;
  unit?: string;
};
export type Method = "packages" | "contents" | "check" | "individual";
export type Plan = { unit: string; category: Category; batches: Method[] };
export type Change = {
  id: string;
  unit: string;
  category: Category;
  amounts: (number | null)[];
  selected: boolean[];
  sizes?: boolean[];
};
export type ReviewRow = {
  item: Item;
  source: Original;
  issues: string[];
  blocked: string;
  approved: string[];
  complete: boolean;
  plan?: Plan;
};
function requireValid(value: unknown): asserts value {
  if (!value)
    throw Error(
      "Invalid stock proposal. Check source, category, canonical unit and one method per batch.",
    );
}
function canonical(x: unknown): string {
  return JSON.stringify(x, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
}
function baseline(i: Item) {
  return canonical({
    ...i,
    id: "",
    batches: i.batches.map((b) => ({ ...b, id: "" })),
  });
}
function originalRow(source: unknown) {
  return readStock(
    JSON.stringify({
      format: "shelfcontrol-legacy-inventory",
      version: 1,
      items: [source],
    }),
  )[0];
}
export function reviewRows(s: State): ReviewRow[] {
  return s.items
    .filter((i) => i.legacy)
    .map((item) => {
      const source = item.legacy as Original;
      const { item: before, issues } = originalRow(source);
      const progress = s.stockReviews?.[item.id];
      const approved = progress?.approved ?? [];
      const edited =
        (progress
          ? progress.baseline !== canonical(item)
          : baseline(before) !== baseline(item)) ||
        s.events?.some(
          (e) =>
            e.itemId === item.id ||
            e.source === item.id ||
            e.target === item.id,
        );
      const legacyLock =
        !progress && s.history.some((h) => h.id === "review:" + item.id);
      const complete =
        !!progress &&
        item.batches.length > 0 &&
        item.batches.every((b) => approved.includes(b.id));
      const blocked = legacyLock
        ? "Reviewed previously · older review has no batch markers. Kept locked."
        : complete
          ? "Reviewed previously · complete"
          : edited
            ? "Changed since import · skipped"
            : source.unprocessedQuantity
              ? "Unprocessed stock · check separately"
              : !item.batches.length
                ? "No imported batches to adjust"
                : "";
      return { item, source, issues, blocked, approved, complete };
    });
}
// Compare the full saved allowlist. A v10/v11 copy cannot verify later optional fields.
// Omit these only for a whole source comparison and never restore absent data from the proposal.
function compatible(saved: Original, incoming: Original) {
  const v = structuredClone(incoming);
  if (
    !saved.inventoryEntries.some(
      (e) => e.brand != null || e.packageSize != null || e.packageUnit != null,
    )
  ) {
    for (const e of v.inventoryEntries) {
      delete e.brand;
      delete e.packageSize;
      delete e.packageUnit;
    }
  }
  if (!saved.priceHistory.some((p) => "currency" in (p as object)))
    for (const p of v.priceHistory)
      delete (p as { currency?: string }).currency;
  return canonical(saved) === canonical(v);
}
export function proposals(text: string, rows: ReviewRow[]) {
  requireValid(text.length <= 12000000);
  const draft = JSON.parse(text);
  requireValid(
    draft?.format === "shelfcontrol-stock-review" &&
      draft.version === 1 &&
      Array.isArray(draft.changes) &&
      draft.changes.length > 0 &&
      draft.changes.length <= 1000,
  );
  const result = new Map<string, Plan>();
  let skipped = 0;
  const seen = new Set<string>();
  for (const change of draft.changes) {
    requireValid(
      change &&
        Object.keys(change).every((k) =>
          ["source", "unit", "category", "batches"].includes(k),
        ),
    );
    const { source, unit: u, category, batches } = change;
    const before = originalRow(source).item,
      raw = before.legacy as Original;
    requireValid(
      typeof u === "string" &&
        knownUnit(u) &&
        u === unit(u) &&
        categories.includes(category) &&
        Array.isArray(batches) &&
        batches.length === before.batches.length &&
        batches.every((m) =>
          ["check", "contents", "packages", "individual"].includes(m),
        ),
    );
    const matches = rows.filter(
      (r) => r.item.name === before.name && compatible(r.source, raw),
    );
    if (matches.length !== 1 || matches[0].blocked) {
      skipped++;
      continue;
    }
    const id = matches[0].item.id;
    if (seen.has(id)) {
      if (result.delete(id)) skipped++;
      skipped++;
      continue;
    }
    seen.add(id);
    result.set(id, { unit: u, category, batches });
  }
  return { result, skipped };
}
const whole = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n > 0;
function valid(n: unknown, u: string): n is number {
  return (
    typeof n === "number" &&
    Number.isFinite(n) &&
    n >= 0 &&
    n <= 1e8 &&
    (!["pack", "can"].includes(u) || Number.isSafeInteger(n))
  );
}
export function suggest(
  row: ReviewRow,
  index: number,
  u: string,
  method: Method,
): number | null {
  const e = row.source.inventoryEntries[index];
  if (
    !e ||
    e.isOpened ||
    e.openedDate ||
    /variable|assorted|mixed|open(ed)?\b/i.test(e.label || "") ||
    !whole(e.quantity) ||
    !knownUnit(u) ||
    row.issues.some((t) => /differs|negative|expiry/i.test(t))
  )
    return null;
  if (method === "packages" && groups.Packaging.includes(u)) return e.quantity;
  if (
    method === "individual" &&
    u === "pack" &&
    whole(e.amount) &&
    /^servings?$/i.test(e.unit?.trim() || "")
  ) {
    const count = e.quantity * e.amount;
    return valid(count, u) ? count : null;
  }
  if (
    method !== "contents" ||
    !e.amount ||
    e.amount <= 0 ||
    !e.unit ||
    !knownUnit(e.unit)
  )
    return null;
  const n = convert(e.quantity * e.amount, e.unit, u);
  return valid(n, u) ? n : null;
}
export function printed(
  e: Evidence | undefined,
  u: string,
): Retail | undefined {
  if (!e) return;
  const v: Retail = {};
  if (e.brand?.trim() && e.brand.length <= 100) v.brand = e.brand.trim();
  const size = e.packageSize ?? e.amount,
    basis = e.packageSize != null ? e.packageUnit : e.unit;
  if (
    groups.Packaging.includes(u) &&
    size &&
    size > 0 &&
    size <= 1e8 &&
    basis &&
    [...groups.Mass, ...groups.Volume].includes(unit(basis))
  ) {
    v.size = size;
    v.unit = unit(basis);
  }
  return v;
}
export function applyReview(
  s: State,
  revision: number,
  changes: Change[],
): State {
  if (
    s.revision !== revision ||
    !changes.length ||
    new Set(changes.map((c) => c.id)).size !== changes.length
  )
    throw Error("Review changed. Reload and check again.");
  const rows = reviewRows(s);
  const out = structuredClone(s);
  for (const change of changes) {
    const { id, category, unit: u, amounts, selected } = change;
    const row = rows.find((r) => r.item.id === id);
    const i = out.items.find((r) => r.id === id);
    requireValid(
      row &&
        !row.blocked &&
        i &&
        categories.includes(category) &&
        knownUnit(u) &&
        unit(u) === u &&
        amounts.length === i.batches.length &&
        selected.length === amounts.length &&
        (!change.sizes ||
          (change.sizes.length === selected.length &&
            change.sizes.every((x) => typeof x === "boolean"))) &&
        selected.some(Boolean) &&
        selected.every((x) => typeof x === "boolean"),
    );
    if (
      row.approved.length &&
      (category !== i.category ||
        u !== i.unit ||
        i.batches.some((b, k) => selected[k] && row.approved.includes(b.id)))
    )
      throw Error(
        "Previously reviewed batches and their unit cannot be changed here.",
      );
    if (u !== i.unit && !selected.every(Boolean))
      throw Error("Review every batch before changing the item unit.");
    const details: string[] = [];
    i.batches.forEach((b, k) => {
      if (!selected[k]) return;
      const n = amounts[k];
      requireValid(valid(n, u));
      details.push(
        (b.label || b.location || "Batch") +
          " #" +
          (k + 1) +
          " " +
          (b.quantity ?? "?") +
          " " +
          i.unit +
          " → " +
          n +
          " " +
          u,
      );
      b.quantity = n;
      b.retail = printed(row.source.inventoryEntries[k], u) ?? {};
      if (change.sizes && !change.sizes[k]) {
        delete b.retail.size;
        delete b.retail.unit;
      }
      checkRetail(b.retail);
    });
    out.history.push({
      id: "review:" + id + (row.approved.length ? ":" + s.revision : ""),
      date: today(),
      description:
        "Stock review · " +
        i.name +
        " · " +
        i.category +
        " → " +
        category +
        " · " +
        details.join(", "),
    });
    i.unit = u;
    i.category = category;
    const approved = [
      ...row.approved,
      ...i.batches.filter((_, k) => selected[k]).map((b) => b.id),
    ];
    (out.stockReviews ??= {})[i.id] = { approved, baseline: canonical(i) };
  }
  out.revision++;
  return out;
}
