import {
  barcode,
  convert,
  knownUnit,
  normal,
  retailKey,
  unit,
  validDate,
  type Item,
  type PurchaseLine,
  type State,
} from "./domain";
import { retailText } from "./Variants";

export type Point = {
  date: string;
  store: string;
  value: number;
  deal: boolean;
};
export type Series = {
  key: string;
  variant: string;
  code?: string;
  currency: string;
  basis: string;
  each?: number;
  count?: string;
  points: Point[];
  unclear: boolean;
};
const positive = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n) && n > 0;
const measure = (n: number, u: string) => {
  for (const basis of ["g", "ml"]) {
    const amount = convert(n, u, basis);
    if (amount !== null) return { amount, basis };
  }
};
export function priceBasis(l: PurchaseLine, item: Item) {
  if (l.uncertain) return;
  const stock =
    positive(l.inventoryQuantity) &&
    convert(l.inventoryQuantity, l.inventoryUnit, item.unit);
  const sold = positive(l.purchased) && measure(l.purchased, l.purchaseUnit);
  const actual = stock && measure(stock, item.unit);
  const label =
    l.retail?.size && l.retail.unit
      ? measure(l.retail.size, l.retail.unit)
      : undefined;
  let total = l.totalPrice;
  let measured = actual || sold;
  let count = stock && !actual ? stock : undefined;
  if (!positive(total)) {
    if (
      total !== undefined ||
      l.discount ||
      !positive(l.unitPrice) ||
      !positive(l.basis) ||
      !l.basisUnit
    )
      return;
    total = l.unitPrice;
    measured = measure(l.basis, l.basisUnit);
    count =
      !measured && unit(l.basisUnit) === unit(item.unit) ? l.basis : undefined;
  }
  if (!measured && count && label)
    measured = { basis: label.basis, amount: count * label.amount };
  if (measured && positive(measured.amount)) {
    return {
      basis: measured.basis,
      value: (100 * total) / measured.amount,
      each:
        count &&
        label?.basis === measured.basis &&
        Math.abs(count * label.amount - measured.amount) < 1e-7
          ? label.amount
          : undefined,
    };
  }
  if (count && knownUnit(item.unit))
    return { basis: unit(item.unit), value: total / count, each: undefined };
}
export function identity(l: PurchaseLine) {
  let code = "";
  if (l.code) {
    try {
      code = barcode(l.code);
    } catch {
      return undefined;
    }
  }
  return JSON.stringify([code, normal(l.variant || ""), retailKey(l.retail)]);
}
type Legacy = {
  date?: string;
  store?: string;
  unitStr?: string;
  price?: number;
  quantity?: number;
  dealPrice?: number;
  dealQuantity?: number;
  isDiscount?: boolean;
  currency?: string;
};
export function priceHistory(s: State, item: Item, day: string) {
  const map = new Map<string, Series>();
  let excluded = 0;
  function add(
    l: PurchaseLine,
    date: string,
    store: string,
    deal: boolean,
    legacy = false,
  ) {
    const product = identity(l);
    if (!product) {
      excluded++;
      return;
    }
    const rate = priceBasis(l, item);
    if (!rate || !positive(rate.value) || !validDate(date) || date > day) {
      excluded++;
      return;
    }
    const currency = l.currency || "";
    const key = JSON.stringify([
      product,
      currency,
      rate.basis,
      rate.each ?? null,
      legacy,
    ]);
    const variant = [l.variant, retailText(l.retail), l.code]
      .filter(Boolean)
      .join(" · ");
    const series: Series = map.get(key) ?? {
      key,
      currency,
      code: l.code,
      basis: rate.basis,
      each: rate.each,
      count: rate.each ? item.unit : undefined,
      variant:
        (legacy ? "Imported · " : "") + (variant || "Variant unspecified"),
      points: [],
      unclear:
        !currency || (!l.code && !l.retail?.size && !measure(1, rate.basis)),
    };
    series.points.push({
      date,
      store: store || "Store unknown",
      value: rate.value,
      deal,
    });
    map.set(key, series);
  }
  for (const p of s.purchases)
    for (const l of p.lines)
      if (l.itemId === item.id) add(l, p.date, p.store, !!l.discount);
  const old = (item.legacy as { priceHistory?: Legacy[] } | undefined)
    ?.priceHistory;
  if (Array.isArray(old))
    for (const r of old) {
      // v1 stored both unit prices and totals. A regular multi-unit row is ambiguous.
      const amount = r.isDiscount ? r.dealQuantity : r.quantity;
      const total = r.isDiscount ? r.dealPrice : r.price;
      const u = r.unitStr;
      if (
        !u ||
        !knownUnit(u) ||
        !positive(amount) ||
        !positive(total) ||
        (!r.isDiscount && amount !== 1) ||
        (!measure(1, u) && unit(u) !== unit(item.unit))
      ) {
        excluded++;
        continue;
      }
      add(
        {
          name: item.name,
          itemId: item.id,
          category: item.category,
          id: "",
          location: "",
          label: "",
          tags: [],
          inventoryQuantity: amount,
          inventoryUnit: u,
          purchased: amount,
          purchaseUnit: u,
          totalPrice: total,
          currency: r.currency,
        },
        r.date || "",
        r.store || "",
        !!r.isDiscount,
        true,
      );
    }
  const series = [...map.values()];
  for (const g of series) g.points.sort((a, b) => a.date.localeCompare(b.date));
  series.sort((a, b) =>
    b.points.at(-1)!.date.localeCompare(a.points.at(-1)!.date),
  );
  return { series, excluded };
}
export function stats(points: Point[], day: string) {
  const values = points.map((p) => p.value).sort((a, b) => a - b);
  const last = points.at(-1)!;
  const dates = new Set(
    points
      .filter((p) => Date.parse(day) - Date.parse(p.date) <= 90 * 86400000)
      .map((p) => p.date),
  );
  return {
    last,
    typical:
      (values[Math.floor((values.length - 1) / 2)] +
        values[Math.floor(values.length / 2)]) /
      2,
    best: values[0],
    stale: !dates.size,
    enough: dates.size >= 2,
  };
}
export function quote(g: Series, total: number, quantity: number, u: string) {
  if (!positive(total) || !positive(quantity)) return;
  if (!["g", "ml"].includes(g.basis))
    return u === g.basis ? total / quantity : undefined;
  const n =
    u === g.count && g.each ? quantity * g.each : convert(quantity, u, g.basis);
  if (n && positive(n)) return (total * 100) / n;
}
export function advice(
  g: Series,
  day: string,
  amount?: number,
  confirmed = false,
) {
  const a = stats(g.points, day);
  if (a.stale) return "Last price is over 90 days old. Check a newer price.";
  if (!a.enough)
    return "Need prices from two dates in the last 90 days for guidance.";
  if (g.unclear && !confirmed)
    return "Confirm the comparison before using this quote.";
  if (!positive(amount)) return "Enter the shelf price and quantity.";
  const diff = Math.trunc(
    100 * (amount / a.typical - 1) + Math.sign(amount - a.typical) * 1e-9,
  );
  if (diff <= -10)
    return "Good price · " + -diff + "% below typical. Buy if needed.";
  if (diff >= 10) return "Above typical by " + diff + "%. Wait if you can.";
  return "Near the typical price. Buy if needed.";
}
