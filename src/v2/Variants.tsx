import type { ReactNode } from "react";
import {
  convert,
  batchRetail,
  normal,
  ordered,
  retailKey,
  retailSize,
  stock,
  today,
  unit,
  type Batch,
  type Item,
  type PurchaseLine,
  type Retail,
  type State,
} from "./domain";
import { UnitSelect } from "./Controls";

export { batchRetail } from "./domain";
export function sizeText(v?: Retail) {
  return v?.size && v.unit ? v.size + " " + v.unit : "Size unspecified";
}
export function retailText(v?: Retail) {
  return [v?.brand, v?.size ? sizeText(v) : ""].filter(Boolean).join(" · ");
}
export function comparison(l: PurchaseLine) {
  if (l.totalPrice === undefined || !l.inventoryQuantity) return;
  for (const u of ["g", "ml"]) {
    let n = convert(l.inventoryQuantity, l.inventoryUnit, u);
    // A fixed size is per individual stock unit, never per bag purchased.
    if (
      n === null &&
      !["g", "kg", "oz", "lb", "ml", "l"].includes(unit(l.inventoryUnit)) &&
      l.retail?.size &&
      l.retail.unit
    ) {
      const each = convert(l.retail.size, l.retail.unit, u);
      if (each !== null) n = l.inventoryQuantity * each;
    }
    if (n && Number.isFinite(n))
      return (
        (l.currency || "CAD") +
        " " +
        ((100 * l.totalPrice) / n).toFixed(2) +
        " / 100 " +
        u
      );
  }
}
export function choices(s: State, itemId: string) {
  const values = [
    ...s.purchases.flatMap((p) =>
      p.lines.filter((l) => l.itemId === itemId).map((l) => l.retail),
    ),
    ...(s.items.find((i) => i.id === itemId)?.batches.map(batchRetail) ?? []),
  ];
  const options = new Map<string, Retail>();
  for (const v of values) if (v && retailText(v)) options.set(retailKey(v), v);
  return [...options.values()];
}
export function VariantInput({
  s,
  l,
  patch,
}: {
  s: State;
  l: Pick<PurchaseLine, "retail" | "itemId" | "inventoryUnit" | "code">;
  patch: (x: Partial<PurchaseLine>) => void;
}) {
  const v = l.retail,
    options = choices(s, l.itemId);
  function change(delta: Retail) {
    const next = { ...v, ...delta };
    patch({
      retail:
        next.brand || next.size !== undefined || next.unit ? next : undefined,
    });
  }
  return (
    <details>
      <summary>Brand &amp; size · {retailText(v) || "Optional"}</summary>
      {!l.code && options.length > 0 && (
        <label>
          Saved variant
          <select
            value=""
            onChange={(e) => patch({ retail: options[+e.target.value] })}
          >
            <option value="" disabled>
              Choose or enter below
            </option>
            {options.map((r, j) => (
              <option key={j} value={j}>
                {retailText(r)}
              </option>
            ))}
          </select>
        </label>
      )}
      <small>
        {["g", "kg", "oz", "lb", "l", "ml"].includes(unit(l.inventoryUnit))
          ? "Printed package size."
          : "Printed contents of one " +
            (l.inventoryUnit || "stock unit") +
            "."}{" "}
        Leave blank for variable prep bags. This won’t change the stock count.
      </small>
      <div className="row">
        <label>
          Brand
          <input
            maxLength={100}
            value={v?.brand || ""}
            onChange={(e) => change({ brand: e.target.value })}
          />
        </label>
        <label>
          Retail size
          <input
            type="number"
            min="0"
            step="any"
            value={v?.size ?? ""}
            onChange={(e) =>
              change(
                e.target.value
                  ? { size: +e.target.value }
                  : { size: undefined, unit: undefined },
              )
            }
          />
        </label>
        <label>
          Size unit
          <UnitSelect
            value={v?.unit || ""}
            onChange={(e) => change({ unit: e.target.value || undefined })}
          />
        </label>
      </div>
      {v && (
        <button type="button" onClick={() => patch({ retail: undefined })}>
          Clear variant
        </button>
      )}
    </details>
  );
}
export function groupStock(
  s: State,
  i: Item,
  location: string,
  scoped?: Batch[],
) {
  const batches =
    scoped ?? ordered(i).filter((b) => !location || b.location === location);
  const sizes = new Map<
    string,
    {
      title: string;
      batches: Batch[];
      brands: Map<string, { title: string; batches: Batch[] }>;
    }
  >();
  let grouped = false;
  for (const b of batches) {
    const v = batchRetail(b),
      size = retailSize(v);
    const sku = b.code
      ? s.products?.find((x) => x.code === b.code && x.itemId === i.id)
      : undefined;
    const name = [v?.brand?.trim(), sku?.variant || b.code]
      .filter(Boolean)
      .join(" · ");
    if (name || size) grouped = true;
    const group = sizes.get(size) ?? {
      title: sizeText(v),
      batches: [] as Batch[],
      brands: new Map<string, { title: string; batches: Batch[] }>(),
    };
    const key = JSON.stringify([normal(name), b.code]);
    const brand = group.brands.get(key) ?? {
      title: name || "Brand unspecified",
      batches: [] as Batch[],
    };
    brand.batches.push(b);
    group.brands.set(key, brand);
    group.batches.push(b);
    sizes.set(size, group);
  }
  return { grouped, sizes, batches };
}
export function quantityText(i: Item, batches: Batch[]) {
  const a = stock({ ...i, batches });
  return [
    a.quantity || !a.unknown
      ? Number(a.quantity.toFixed(3)) +
        " " +
        (a.quantity !== 1 && ["can", "pack", "portion"].includes(i.unit)
          ? i.unit + "s"
          : i.unit)
      : "",
    a.unknown ? "unknown" : "",
    batches.some((b) => b.pending) ? "pending" : "",
  ]
    .filter(Boolean)
    .join(" + ");
}
export function BatchGroups({
  s,
  i,
  loc,
  render,
  scoped,
}: {
  s: State;
  i: Item;
  loc: string;
  scoped?: Batch[];
  render: (b: Batch, compact: boolean, brand?: string) => ReactNode;
}) {
  const { grouped, sizes, batches } = groupStock(s, i, loc, scoped);
  if (!grouped) return <>{batches.map((b) => render(b, false))}</>;
  const first = ordered({ ...i, batches }).find(
    (b) =>
      !b.pending &&
      b.quantity &&
      (!b.expires || b.expires >= today()) &&
      !b.tags.includes("soup"),
  );
  return (
    <>
      {[...sizes].map(([key, g]) => {
        const rows = [...g.brands].map(([k, brand]) => (
          <div key={k}>
            {brand.batches.length > 1 && (
              <strong>
                {brand.title} · {quantityText(i, brand.batches)}
              </strong>
            )}
            {brand.batches.map((b) =>
              render(
                b,
                batches.length > 1,
                brand.batches.length === 1 ? brand.title : undefined,
              ),
            )}
          </div>
        ));
        const hint = first &&
          g.batches.includes(first) &&
          batches.length > 1 && (
            <small>
              Use first · {first.location} {first.expires}
            </small>
          );
        if (sizes.size === 1)
          return (
            <div className="size-group" key={key}>
              <strong>{g.title}</strong>
              {hint}
              {rows}
            </div>
          );
        return (
          <details className="size-group" key={key}>
            <summary>
              {g.title}
              <b>{quantityText(i, g.batches)}</b>
              {hint}
            </summary>
            {rows}
          </details>
        );
      })}
    </>
  );
}
export function BatchActions({
  compact,
  children,
}: {
  compact: boolean;
  children: ReactNode;
}) {
  return compact ? (
    <details>
      <summary>Use or edit</summary>
      {children}
    </details>
  ) : (
    <>{children}</>
  );
}
export function BatchVariant({ b }: { b: Batch }) {
  const v = batchRetail(b);
  if (b.code || b.prepared) return null;
  return (
    <details>
      <summary>Brand &amp; size · {retailText(v) || "Optional"}</summary>
      <small>
        Printed contents only. Does not change stock or the original receipt.
      </small>
      <div
        className="row"
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target instanceof HTMLInputElement)
            e.preventDefault();
        }}
      >
        <label>
          Brand
          <input name="brand" maxLength={100} defaultValue={v?.brand} />
        </label>
        <label>
          Retail size
          <input
            type="number"
            name="retailSize"
            min="0"
            step="any"
            defaultValue={v?.size}
          />
        </label>
        <label>
          Size unit
          <UnitSelect name="retailUnit" defaultValue={v?.unit || ""} />
        </label>
      </div>
    </details>
  );
}
