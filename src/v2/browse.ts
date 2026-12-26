import {
  categories,
  normal,
  ordered,
  validDate,
  type Batch,
  type State,
  type Item,
} from "./domain";

export const sorts = {
  standard: "Default order",
  name: "Name A–Z",
  newest: "Bought · newest",
  oldest: "Bought · oldest",
  early: "Expiry · earliest",
  late: "Expiry · latest",
};
export type Sort = keyof typeof sorts;
export type Group = "category" | "location";
export type Filter = "all" | "expired" | "soon" | "unknown" | "empty";
export const place = (b: Batch) => b.location.trim() || "Unassigned";
export function expiry(b: Batch, day: string) {
  if (!b.expires || !validDate(b.expires)) return "unknown";
  if (b.expires < day) return "expired";
  return Date.parse(b.expires) - Date.parse(day) < 7 * 86400000
    ? "soon"
    : "later";
}
export function bought(b: Batch, dates: Map<string, string>) {
  // Older imports may have copied dateAdded into bought. It isn't a purchase.
  const legacy = b.legacy as
    { dateBought?: string; dateAdded?: string } | undefined;
  const value =
    legacy?.dateAdded === b.bought && !legacy?.dateBought
      ? undefined
      : b.bought;
  const fallback = dates.get(b.purchaseId || "");
  return value && validDate(value)
    ? value
    : fallback && validDate(fallback)
      ? fallback
      : "";
}
function dateOrder(a: string, b: string, desc: boolean) {
  if (!a || !b) return Number(!a) - Number(!b);
  return desc ? b.localeCompare(a) : a.localeCompare(b);
}
export function inventoryRows(
  s: State,
  view: {
    group: Group;
    sort: Sort;
    filter: Filter;
    day: string;
    category?: string;
    location?: string;
    search?: string;
    showEmpty?: boolean;
  },
) {
  const { group, sort, day, filter } = view;
  const dates = new Map(s.purchases.map((p) => [p.id, p.date]));
  const purchase = sort === "newest" || sort === "oldest";
  const descending = sort === "late" || sort === "newest";
  const byDate = purchase || sort === "early" || sort === "late";
  const stamp = (b: Batch) =>
    purchase
      ? bought(b, dates)
      : b.expires && validDate(b.expires)
        ? b.expires
        : "";
  const rows: {
    item: Item;
    heading: string;
    shown: Batch[];
    stamp: string;
    status: string;
    warning: boolean;
    unresolved: boolean;
  }[] = [];
  for (const item of s.items) {
    if (view.category && item.category !== view.category) continue;
    if (view.search && !normal(item.name).includes(normal(view.search)))
      continue;
    const active = ordered(item).filter((b) => b.quantity !== 0);
    const raw = item.legacy as
      | {
          inventoryQuantity?: number;
          unprocessedQuantity?: number;
          inventoryEntries?: unknown[];
        }
      | undefined;
    const unresolved =
      !active.length &&
      !!raw &&
      !item.setupDate &&
      !s.history.some((h) => h.id === "review:" + item.id) &&
      (!!raw.unprocessedQuantity ||
        (!!raw.inventoryQuantity &&
          !s.events?.some((e) => e.itemId === item.id) &&
          !s.purchases.some((p) =>
            p.lines.some((l) => l.itemId === item.id),
          )) ||
        (raw.inventoryQuantity == null &&
          Array.isArray(raw.inventoryEntries) &&
          !raw.inventoryEntries.length));
    if (filter === "empty" && (active.length || unresolved)) continue;
    if (
      !active.length &&
      !unresolved &&
      !view.showEmpty &&
      !view.search?.trim() &&
      filter !== "empty"
    )
      continue;
    const sets = new Map<string, Batch[]>();
    if (
      !active.length &&
      !view.location &&
      (filter === "empty" || filter === "all")
    )
      sets.set(
        group === "location"
          ? unresolved
            ? "Unassigned"
            : "Out of stock"
          : item.category,
        [],
      );
    for (const b of active) {
      if (view.location && place(b) !== view.location) continue;
      if (filter !== "all" && expiry(b, day) !== filter) continue;
      const heading = group === "location" ? place(b) : item.category;
      const list = sets.get(heading) ?? [];
      list.push(b);
      sets.set(heading, list);
    }
    for (const [heading, shown] of sets) {
      if (byDate)
        shown.sort((a, b) => dateOrder(stamp(a), stamp(b), descending));
      const statuses = new Set(shown.map((b) => expiry(b, day)));
      const nearest = shown
        .map((b) => b.expires)
        .filter((d): d is string => !!d && validDate(d))
        .sort()[0];
      const notes = [];
      if (!shown.length)
        notes.push(unresolved ? "Check original stock" : "Out of stock");
      if (statuses.has("expired")) {
        const expired = shown.filter((b) => expiry(b, day) === "expired");
        const n = expired.reduce((sum, b) => sum + (b.quantity ?? 0), 0);
        notes.push(
          expired.some((b) => b.quantity === null)
            ? "Expired · quantity unknown"
            : Number(n.toFixed(4)) + " expired",
        );
      }
      if (statuses.has("soon")) notes.push("Due soon");
      if (nearest) notes.push("Expiry " + nearest);
      if (statuses.has("unknown"))
        notes.push(
          shown.length > 1 && nearest ? "Some undated" : "Expiry unknown",
        );
      if (shown.some((b) => b.pending)) notes.push("Prep pending");
      const value = shown.length ? stamp(shown[0]) : "";
      if (shown.length && purchase)
        notes.unshift(value ? "Bought " + value : "Purchase date unknown");
      if (sort === "late" && value && value !== nearest)
        notes.unshift("Latest " + value);
      rows.push({
        heading,
        item,
        shown,
        stamp: value,
        status: notes.join(" · "),
        unresolved,
        warning: statuses.has("expired") || statuses.has("soon"),
      });
    }
  }
  const rank = (h: string) =>
    h === "Out of stock" ? 2 : h === "Unassigned" ? 1 : 0;
  return rows.sort((a, b) => {
    if (a.heading !== b.heading)
      return group === "category"
        ? categories.indexOf(a.item.category) -
            categories.indexOf(b.item.category)
        : rank(a.heading) - rank(b.heading) ||
            a.heading.localeCompare(b.heading);
    return (
      (byDate ? dateOrder(a.stamp, b.stamp, descending) : 0) ||
      (sort === "standard" ? 0 : a.item.name.localeCompare(b.item.name))
    );
  });
}
