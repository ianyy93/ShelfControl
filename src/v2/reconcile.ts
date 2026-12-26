import {
  categories,
  validDate,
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
export type Plan = {
  packageLabel?: string;
  unit: string;
  category: Category;
  batches: Method[];
};
export type Change = {
  id: string;
  unit: string;
  category: Category;
  amounts: (number | null)[];
  selected: boolean[];
  sizes?: boolean[];
  portions?: boolean[];
  packageLabel?: string;
};
export type ReviewRow = {
  item: Item;
  source: Original;
  issues: string[];
  blocked: string;
  edited: boolean;
  legacyLock: boolean;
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
      return {
        item,
        source,
        issues,
        edited,
        legacyLock,
        blocked: item.setupDate ? "Setup saved · " + item.setupDate : blocked,
        approved,
        complete,
      };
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
          ["source", "unit", "category", "batches", "packageLabel"].includes(k),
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
    const label = change.packageLabel;
    requireValid(
      label === undefined ||
        (u === "pcs" && [...groups.Packaging, "head"].includes(label)),
    );
    result.set(id, {
      unit: u,
      category,
      batches,
      ...(label ? { packageLabel: label } : {}),
    });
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
  if (method === "packages" && (u === "pcs" || groups.Packaging.includes(u)))
    return e.quantity;
  if (
    method === "individual" &&
    (u === "pack" || u === "pcs") &&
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
    (groups.Packaging.includes(u) || u === "pcs") &&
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
      if (change.packageLabel && u === "pcs" && !change.portions?.[k]) {
        requireValid(
          [...groups.Packaging, "head"].includes(change.packageLabel),
        );
        b.packageLabel = change.packageLabel;
      }
      if (change.portions?.[k]) {
        requireValid(change.portions[k] === true && u !== "portion" && n > 0);
        b.prepared = true;
        i.consume = "whole";
        details.push("One prepared portion");
      }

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
    if (i.unit !== u) {
      if (i.shopping) i.shoppingUnit ??= i.unit;
      if (!change.portions?.some(Boolean))
        i.consume = u === "pcs" || u === "portion" ? 1 : "manual";
    }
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

// The grouped path accepts complete, unchanged evidence only. Individual reviews
// can still supply a physical count when the old package record is incomplete.
export function groupChange(row: ReviewRow, plan?: Plan): Change | undefined {
  const i = row.item;
  if (
    !plan ||
    row.blocked ||
    row.approved.length ||
    !i.batches.length ||
    plan.category === "Other" ||
    row.source.category?.toLowerCase() === "frozen" ||
    plan.batches.length !== i.batches.length
  )
    return;
  const amounts = i.batches.map((_, k) => {
    const method = plan.batches[k],
      e = row.source.inventoryEntries[k];
    if (
      !e ||
      method === "individual" ||
      method === "check" ||
      /variable|assorted|mixed|opened|multi[- ]?pack|\d+\s*[x×]\s*\d+/i.test(
        e.label || "",
      )
    )
      return null;
    if (method === "packages") {
      if (
        !whole(row.source.inventoryQuantity) ||
        !plan.packageLabel ||
        plan.unit !== "pcs"
      )
        return null;
      if (
        ["bag", "pack", "package", "box", "case", "tray"].includes(
          plan.packageLabel,
        ) &&
        !(e.amount === 1 && unit(e.unit || "") === "pcs")
      )
        return null;
      if (
        e.amount &&
        e.amount !== 1 &&
        ![...groups.Mass, ...groups.Volume].includes(unit(e.unit || ""))
      )
        return null;
    }
    const n = suggest(row, k, plan.unit, method);
    return n !== null && n > 0 ? n : null;
  });
  if (amounts.includes(null)) return;
  return {
    id: i.id,
    unit: plan.unit,
    category: plan.category,
    amounts,
    selected: amounts.map(() => true),
    sizes: amounts.map(
      (_, k) =>
        plan.batches[k] === "packages" ||
        !!row.source.inventoryEntries[k].packageSize,
    ),
    packageLabel: plan.packageLabel,
  };
}

// Setup normalizes recorded evidence. It never accepts replacement quantities.
type Rule = "count" | "measured" | "contents" | "unknown" | "printedPack";
type SetupLine = {
  source: Original;
  unit: string;
  category: Category;
  rules: Rule[];
  packageLabel?: string;
};
export type SetupFile = {
  format: "shelfcontrol-setup";
  version: 1;
  asOf: string;
  changes: SetupLine[];
};
export function setupPreview(s: State, file: SetupFile) {
  requireValid(
    file.format === "shelfcontrol-setup" &&
      file.version === 1 &&
      validDate(file.asOf) &&
      Array.isArray(file.changes) &&
      file.changes.length > 0 &&
      file.changes.length <= 1000,
  );
  const rows = reviewRows(s);
  const keyed = new Map<string, ReviewRow[]>();
  for (const row of rows) {
    const k = canonical(row.source);
    keyed.set(k, [...(keyed.get(k) ?? []), row]);
  }
  const seen = new Set<string>();
  const changes = file.changes.flatMap((c) => {
    requireValid(
      c &&
        Array.isArray(c.rules) &&
        categories.includes(c.category) &&
        ["pcs", "portion", ...groups.Mass, ...groups.Volume].includes(c.unit) &&
        c.rules.every((m) =>
          ["count", "measured", "contents", "unknown", "printedPack"].includes(
            m,
          ),
        ) &&
        (!c.packageLabel ||
          (c.unit === "pcs" && groups.Packaging.includes(c.packageLabel))),
    );
    const key = canonical(c.source);
    requireValid(!seen.has(key));
    seen.add(key);
    const matches = keyed.get(key);
    if (matches?.length !== 1) return [];
    const r = matches[0],
      i = r.item,
      entries = r.source.inventoryEntries;
    if (
      i.setupDate ||
      s.stockReviews?.[i.id] ||
      r.edited ||
      r.legacyLock ||
      r.source.unprocessedQuantity ||
      entries.length !== i.batches.length ||
      (!entries.length && r.source.inventoryQuantity !== 0) ||
      s.purchases.some((p) => p.lines.some((l) => l.itemId === i.id))
    )
      return [];
    requireValid(i.batches.length === c.rules.length);
    const after = structuredClone(i);
    after.category = c.category;
    after.unit = c.unit;
    after.setupDate = file.asOf;
    if (!after.shopping) after.shoppingUnit = c.unit;
    after.consume = ["pcs", "portion"].includes(c.unit) ? 1 : "manual";
    after.batches.forEach((b, k) => {
      const e = entries[k],
        rule = c.rules[k];
      const q = e?.quantity,
        u = unit(e?.unit || "");
      let n: number | null = null;
      if (
        e &&
        q != null &&
        Number.isFinite(q) &&
        q >= 0 &&
        !r.issues.some((x) => /differs|negative|expiry/i.test(x))
      ) {
        if (q === 0) n = 0;
        else if (!e.isOpened && !e.openedDate) {
          if (
            rule === "count" &&
            c.unit === "pcs" &&
            whole(q) &&
            (u === "pcs" ||
              (groups.Packaging.includes(u) && u === c.packageLabel) ||
              (!!c.packageLabel &&
                e.amount > 0 &&
                [...groups.Mass, ...groups.Volume].includes(u)))
          )
            n = q;
          if (
            rule === "printedPack" &&
            c.unit === "pcs" &&
            whole(q) &&
            u === "pcs" &&
            e.amount == null
          ) {
            const sizes = [...i.name.matchAll(/\b([1-9]\d*)[- ]pack\b/gi)];
            if (sizes.length === 1) n = q * Number(sizes[0][1]);
          }
          if (rule === "measured" && e.amount == null && u && knownUnit(u))
            n = convert(q, u, c.unit);
          if (rule === "contents" && whole(q) && e.amount && e.amount > 0) {
            const from =
              c.unit === "pcs" && ["can", "bottle"].includes(u) ? "pcs" : u;
            n = convert(q * e.amount, from, c.unit);
          }
        }
      }
      if (
        n !== null &&
        (!valid(n, c.unit) ||
          (["pcs", "portion"].includes(c.unit) && !Number.isSafeInteger(n)))
      )
        n = null;
      b.quantity = n;
      b.retail = printed(e, c.unit) ?? {};
      if ((!e?.packageSize && rule !== "count") || !c.packageLabel) {
        delete b.retail.size;
        delete b.retail.unit;
      }
      if (c.packageLabel) b.packageLabel = c.packageLabel;
      checkRetail(b.retail);
    });
    return [
      {
        before: i,
        after,
        needs: after.batches.filter((b) => b.quantity === null).length,
      },
    ];
  });
  return {
    changes,
    skipped: file.changes.length - changes.length,
    revision: s.revision,
  };
}
export function applySetup(s: State, revision: number, file: SetupFile) {
  if (s.revision !== revision)
    throw Error("Stock changed. Preview setup again.");
  const { changes } = setupPreview(s, file);
  if (!changes.length) throw Error("No eligible setup changes.");
  const replacements = new Map(changes.map((x) => [x.before.id, x.after]));
  requireValid(replacements.size === changes.length);
  return {
    ...s,
    revision: s.revision + 1,
    items: s.items.map((i) => replacements.get(i.id) ?? i),
    history: [
      ...s.history,
      {
        id: "setup:" + revision,
        date: today(),
        description:
          "Recorded setup from " +
          file.asOf +
          " · " +
          changes.length +
          " items · " +
          changes.filter((x) => x.needs).length +
          " need physical counts. No stocktake recorded.",
      },
    ],
  };
}
