import {
  barcode,
  convert,
  normal,
  retailSize,
  retailKey,
  batchRetail,
  type State,
  type PurchaseLine,
  type Item,
  type Retail,
  type Product,
} from "./domain";
const words = (s: string) =>
  normal(s)
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));
const grams = (s: string) =>
  new Set([...s].slice(1).map((_, i) => s.slice(i, i + 2)));
function fuzzy(a: string, b: string) {
  const x = grams(a),
    y = grams(b);
  return (2 * [...x].filter((g) => y.has(g)).length) / (x.size + y.size || 1);
}
export type Candidate = {
  item: Item;
  product?: Product;
  retail?: Retail;
  reason: string;
  conflict: string;
  score: number;
};
export function candidates(
  s: State,
  store: string,
  l: Pick<
    PurchaseLine,
    "name" | "alias" | "code" | "inventoryUnit" | "retail" | "itemId"
  >,
) {
  const text = words(l.alias || l.name).join(" ");
  let code = "";
  if (l.code)
    try {
      code = barcode(l.code);
    } catch {
      return [];
    }
  const list: Candidate[] = [];
  const previous = s.purchases
    .filter((p) => normal(p.store) === normal(store))
    .flatMap((p) =>
      p.lines.filter(
        (x) =>
          x.alias && normal(x.alias) === normal(l.alias || l.name) && !x.code,
      ),
    );
  const saved = s.purchases.flatMap((p) => p.lines);

  for (const item of s.items) {
    const name = words(item.name).join(" ");
    const exact = !!text && text === name;
    const similarity = text
      ? Math.max(
          fuzzy(text, name),
          text.length >= 3 && (name.includes(text) || text.includes(name))
            ? 0.7
            : 0,
        )
      : 0;
    const products = s.products?.filter((p) => p.itemId === item.id) || [];
    const variants = new Map<string, Retail>();
    for (const r of [
      ...item.batches.map(batchRetail),
      ...saved.filter((x) => x.itemId === item.id).map((x) => x.retail),
    ]) {
      if (r && (r.brand || r.size)) variants.set(retailKey(r), r);
    }
    for (const p of products) variants.delete(retailKey(p.retail));
    function rank(product?: Product, retail = product?.retail) {
      const known = !!product && product.code === code;
      const alias =
        (!product &&
          previous.some(
            (x) =>
              x.itemId === item.id && retailKey(x.retail) === retailKey(retail),
          )) ||
        product?.aliases.some(
          (a) =>
            a.store === normal(store) && a.text === normal(l.alias || l.name),
        );
      const brand =
        l.retail?.brand && retail?.brand
          ? normal(l.retail.brand) === normal(retail.brand)
          : undefined;
      const size =
        l.retail?.size && retail?.size
          ? retailSize(l.retail) === retailSize(retail)
          : undefined;
      const reason = known
        ? "Exact barcode"
        : alias
          ? "Store alias"
          : exact
            ? "Same name"
            : similarity >= 0.48
              ? "Similar name"
              : brand && size
                ? "Brand and size"
                : product &&
                    text.length >= 3 &&
                    words(product.variant).join(" ").includes(text)
                  ? "Product name"
                  : "";
      if (!reason) return;
      const conflict = [
        brand === false && "brand",
        size === false && "size",
        code && product && !known && "barcode",
        l.inventoryUnit &&
          convert(1, l.inventoryUnit, item.unit) === null &&
          "unit",
      ]
        .filter(Boolean)
        .join(", ");
      list.push({
        item,
        product,
        retail,
        reason,
        conflict,
        score:
          (known ? 100 : alias ? 80 : exact ? 60 : similarity * 40) +
          (brand ? 6 : 0) +
          (size ? 6 : 0) -
          (conflict ? 10 : 0),
      });
    }
    for (const product of products) rank(product);
    for (const retail of variants.values()) rank(undefined, retail);
    if (
      (!products.length && !variants.size) ||
      previous.some((x) => x.itemId === item.id && !x.retail)
    )
      rank();
  }
  return list.sort((a, b) => b.score - a.score).slice(0, 3);
}
export function confirmation(
  l: PurchaseLine,
  store: string,
  external: boolean,
) {
  return JSON.stringify([
    store,
    external
      ? l
      : [
          l.name,
          l.itemId,
          l.category,
          l.inventoryUnit,
          l.retail,
          l.code,
          l.variant,
          l.alias,
        ],
  ]);
}
