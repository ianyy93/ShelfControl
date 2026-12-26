import { today } from "./domain";
import { PrepChoice } from "./PrepChoice";
import { UnitSelect, ask } from "./Controls";
import { shortcut, consumeSelected, ordered } from "./domain";
import { useState } from "react";
import {
  barcode,
  bagCount,
  editItem,
  convert,
  findAlias,
  processStock,
  yieldReview,
  unit,
  type Item,
  type State,
  type PurchaseLine,
  type Edit,
  type Batch,
} from "./domain";
type Props = {
  s: State;
  save: (edit: Edit, msg?: string, actionKey?: string) => Promise<boolean>;
};
export function Code({
  s,
  save,
  line,
  patch,
  store = "",
}: Props & {
  line?: PurchaseLine;
  patch?: (v: Partial<PurchaseLine>) => void;
  store?: string;
}) {
  const [raw, set] = useState(""),
    [msg, say] = useState(""),
    [key, select] = useState("");
  const product = s.products?.find((x) => x.code === (line ? line.code : key));
  const item = s.items.find((i) => i.id === product?.itemId);
  function lookup(value: string) {
    try {
      const code = barcode(value),
        sku = s.products?.find((x) => x.code === code),
        i = s.items.find((x) => x.id === sku?.itemId);
      select(code);
      say(
        sku
          ? sku.variant
          : "Unknown code · Confirm item and variant in Record purchase",
      );
      if (sku && i)
        patch?.({
          code,
          variant: sku.variant,
          retail: sku.retail,
          itemId: i.id,
          pending: undefined,
          prepared: false,
          consume: undefined,
          name: i.name,
          category: i.category,
          inventoryUnit: i.unit,
          inventoryQuantity: null,
          packsPerBag: undefined,
          ...(line && "sameAsStock" in line
            ? { sameAsStock: true, purchased: 1, purchaseUnit: "" }
            : {}),
        });
      else patch?.({ code, variant: "", retail: undefined });
    } catch (e) {
      select("");
      patch?.({ code: undefined, variant: undefined });
      say(String(e));
    }
  }
  const alias = line && findAlias(s, store, line.alias || line.name);
  return (
    <details>
      <summary>Barcode & product</summary>
      <label>
        UPC-A or EAN
        <input
          inputMode="numeric"
          value={raw}
          onChange={(e) => {
            set(e.target.value);
            select("");
            say("");
            if (line?.code) patch?.({ code: undefined, variant: undefined });
          }}
        />
      </label>
      <button type="button" onClick={() => lookup(raw)}>
        Look up
      </button>
      <label>
        Camera photo · experimental
        <input
          type="file"
          accept="image/*"
          capture="environment"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
              const Detector = (window as any).BarcodeDetector;
              const results = await new Detector({
                formats: ["ean_13", "ean_8", "upc_a"],
              }).detect(await createImageBitmap(file));
              if (results.length !== 1) throw Error();
              set(results[0].rawValue);
              lookup(results[0].rawValue);
            } catch {
              say(
                "Camera decoding unavailable or unclear. Enter digits manually.",
              );
            }
          }}
        />
      </label>
      <p role="status">{msg}</p>
      {line && patch ? (
        <>
          {line.code && (
            <>
              <b>{line.code}</b>
              <label>
                Variant & size
                <input
                  required
                  value={line.variant || ""}
                  onChange={(e) => patch({ variant: e.target.value })}
                />
              </label>
              <button
                type="button"
                onClick={() => patch({ code: undefined, variant: undefined })}
              >
                Detach code
              </button>
              {product?.size && (
                <button
                  type="button"
                  onClick={() =>
                    patch({
                      ...bagCount(
                        line.purchaseUnit === "bag" ? line.purchased : 1,
                        product.size,
                      ),
                      ...{ sameAsStock: false },
                    })
                  }
                >
                  Apply {product.size} packs per bag
                </button>
              )}
            </>
          )}
          <label>
            Store receipt alias
            <input
              value={line.alias || ""}
              onChange={(e) => patch({ alias: e.target.value })}
            />
          </label>
          {alias && (
            <button type="button" onClick={() => lookup(alias.code)}>
              Match {alias.variant}
            </button>
          )}
        </>
      ) : (
        item &&
        product && (
          <>
            <button
              onClick={() =>
                save(
                  editItem(item.id, "Listed " + product.variant, (i) => {
                    if (i.shopping && i.requestedCode !== key)
                      throw Error("Review current list first");
                    i.requestedCode = key;
                    i.shoppingUnit = i.unit;
                    i.shopping += product.size || 1;
                  }),
                )
              }
            >
              List {product.variant}
            </button>
            {ordered(item)
              .filter((b) => b.code === key && shortcut(item, b))
              .map((b) => (
                <button
                  key={b.id}
                  onClick={async () =>
                    (await ask(
                      shortcut(item, b)!.text + " from " + b.location + "?",
                    )) &&
                    save(
                      consumeSelected(item, b),
                      "Used " +
                        shortcut(item, b)!.quantity +
                        " " +
                        item.unit +
                        " · " +
                        item.name,
                      "consume:" +
                        item.id +
                        ":" +
                        b.id +
                        ":" +
                        shortcut(item, b)!.quantity,
                    )
                  }
                >
                  {shortcut(item, b)!.text} · {b.label} {b.location} ·{" "}
                  {b.quantity} left {b.expires}
                </button>
              ))}
            <small>For manual amounts or other batches, use Inventory.</small>
          </>
        )
      )}
    </details>
  );
}
export function Pricing({
  l,
  patch,
}: {
  l: PurchaseLine;
  patch: (v: Partial<PurchaseLine>) => void;
}) {
  const factor = l.basisUnit && convert(1, "kg", l.basisUnit);
  const priced =
    l.basisUnit && convert(l.purchased, l.purchaseUnit, l.basisUnit);
  const cost =
    l.inventoryQuantity && l.totalPrice !== undefined
      ? l.totalPrice / l.inventoryQuantity
      : undefined;
  return (
    <details open={!!l.uncertain}>
      <summary>Printed price & discount {l.uncertain && "· Review"}</summary>
      <small>Total price is the net line total after discount.</small>
      <label>
        Currency
        <input
          value={l.currency ?? ""}
          placeholder="CAD"
          onChange={(e) => patch({ currency: e.target.value.toUpperCase() })}
        />
      </label>
      {(["unitPrice", "basis", "discount"] as const).map((k, j) => (
        <label key={k}>
          {["Printed unit price", "Price basis quantity", "Line discount"][j]}
          <input
            type="number"
            step="any"
            min="0"
            value={l[k] ?? ""}
            onChange={(e) =>
              patch({ [k]: e.target.value ? +e.target.value : undefined })
            }
          />
        </label>
      ))}
      <label>
        Price basis unit
        <UnitSelect
          value={l.basisUnit || ""}
          onChange={(e) => patch({ basisUnit: e.target.value })}
        />
      </label>
      {l.unitPrice !== undefined && l.basis && factor ? (
        <p>
          Comparable {l.currency}{" "}
          {((l.unitPrice * factor) / l.basis).toFixed(2)}/kg ·{" "}
          {((l.unitPrice * factor * 0.45359237) / l.basis).toFixed(2)}/lb
        </p>
      ) : null}
      {l.unitPrice !== undefined &&
      l.basis &&
      priced &&
      l.totalPrice === undefined ? (
        <button
          type="button"
          onClick={() =>
            patch({
              totalPrice: +(
                (priced * l.unitPrice!) / l.basis! -
                (l.discount || 0)
              ).toFixed(2),
            })
          }
        >
          Use calculated net total
        </button>
      ) : null}
      {l.unitPrice !== undefined && l.basisUnit && priced === null && (
        <small>Pricing unit differs. Verify the printed total manually.</small>
      )}
      {cost !== undefined && (
        <p>
          Average ≈ {l.currency}{" "}
          {(Math.round((cost + Number.EPSILON) * 100) / 100).toFixed(2)}/
          {l.inventoryUnit}
        </p>
      )}
      <label>
        <input
          type="checkbox"
          checked={!!l.uncertain}
          onChange={(e) => patch({ uncertain: e.target.checked })}
        />{" "}
        Uncertain · verify before saving
      </label>
    </details>
  );
}
export function Process({ s, save, i, b }: Props & { i: Item; b: Batch }) {
  const [target, set] = useState(b.pending || i.id);
  const t = s.items.find((x) => x.id === target) ?? i;
  const [rows, update] = useState([
    { quantity: "", label: "", location: b.location, expires: b.expires || "" },
  ]);
  const [input, setInput] = useState(String(b.quantity ?? "")),
    [waste, setWaste] = useState("0"),
    [verified, verify] = useState("");
  const inputAmt = Number(input),
    wasteAmt = Number(waste),
    outs = rows.map((r) => ({
      ...r,
      location: r.location.trim(),
      label:
        r.label.trim() ||
        [b.label || i.name, b.bought, "#" + (rows.indexOf(r) + 1)]
          .filter(Boolean)
          .join(" "),
      quantity: +r.quantity,
    }));

  const review = yieldReview(s, i.id, b.id, target, inputAmt, wasteAmt, outs);
  const checked = !!review?.proof && verified === review.proof;
  if (b.quantity === null || (b.expires && b.expires < today())) return null;
  return (
    <details>
      <summary>Process now · {i.name}</summary>
      <form
        onChangeCapture={() => verify("")}
        onClickCapture={(e) => {
          if ((e.target as Element).closest('button[type="button"]'))
            verify("");
        }}
        onSubmit={(e) => {
          e.preventDefault();
          save(
            (x) =>
              processStock(
                x,
                s.revision,
                i.id,
                b.id,
                target,
                inputAmt,
                wasteAmt,
                outs,
                checked ? verified : undefined,
              ),
            "Processed",
            "process:" +
              i.id +
              ":" +
              b.id +
              ":" +
              target +
              ":" +
              inputAmt +
              ":" +
              wasteAmt +
              ":" +
              JSON.stringify(outs),
          );
        }}
      >
        <label>
          Input ({i.unit})
          <input
            required
            type="number"
            step="any"
            name="input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </label>
        <label>
          Waste ({i.unit})
          <input
            type="number"
            step="any"
            name="waste"
            value={waste}
            onChange={(e) => setWaste(e.target.value)}
          />
        </label>
        <PrepChoice
          s={s}
          save={save}
          source={i}
          value={target}
          choose={(next) => {
            if (next && next !== target) {
              set(next);
              update(rows.map((r) => ({ ...r, quantity: "" })));
            }
          }}
        />
        {rows.map((r, j) => (
          <fieldset key={j}>
            <legend>Batch {j + 1}</legend>
            {(["quantity", "location", "label", "expires"] as const).map(
              (k) => {
                const field = (
                  <label key={k}>
                    {k === "quantity" ? "Yield (" + t.unit + ")" : k}
                    <input
                      type={
                        k === "expires"
                          ? "date"
                          : k === "quantity"
                            ? "number"
                            : "text"
                      }
                      step="any"
                      value={r[k]}
                      onChange={(e) =>
                        update(
                          rows.map((v, n) =>
                            n === j ? { ...v, [k]: e.target.value } : v,
                          ),
                        )
                      }
                    />
                  </label>
                );
                return k === "quantity" ? (
                  field
                ) : (
                  <details key={k}>
                    <summary>
                      {k} ·{" "}
                      {r[k] || (k === "label" ? "Auto #" + (j + 1) : "Unset")}
                    </summary>
                    {field}
                  </details>
                );
              },
            )}
            {j > 0 && (
              <button
                type="button"
                onClick={() => update(rows.filter((_, n) => n !== j))}
              >
                Remove batch
              </button>
            )}
          </fieldset>
        ))}
        <button
          type="button"
          onClick={() =>
            update([
              ...rows,
              {
                location: b.location,
                expires: b.expires || "",
                label: "",
                quantity: "",
              },
            ])
          }
        >
          + Output batch
        </button>
        <small>
          Input cost including waste is shared equally per output unit. Original
          expiry is the latest allowed.
        </small>
        {review && (
          <div aria-live="polite">
            <p>{review.summary}</p>
            {review.unusual && (
              <strong>
                Average input per unit differs by more than a factor of two from
                your last verified yield. Check the units.
              </strong>
            )}
            <label>
              <input
                type="checkbox"
                disabled={!review.proof}
                checked={checked}
                onChange={(e) => verify(e.target.checked ? review.proof : "")}
              />
              I verified this yield and batch split
            </label>
          </div>
        )}
        <button disabled={!!review && !checked}>Confirm processing</button>
      </form>
    </details>
  );
}
export function Units({ save, i, s }: Props & { i: Item }) {
  return (
    <details>
      <summary>Change inventory unit</summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const u = unit(String(new FormData(e.currentTarget).get("unit")));
          if (
            u &&
            (await ask(
              "Review unit change to " +
                u +
                ". Existing stock or targets block changes.",
            ))
          )
            save(
              editItem(i.id, "Unit changed", (x) => {
                if (
                  x.batches.length ||
                  x.shopping ||
                  x.reserve ||
                  s.products?.some((p) => p.itemId === x.id)
                )
                  throw Error("Review stock and targets before changing units");
                x.unit = u;
                delete x.consume;
                delete x.mealsPerUnit;
                delete x.shoppingUnit;
              }),
            );
        }}
      >
        <label>
          New unit
          <UnitSelect stock name="unit" required />
        </label>
        <button>Review change</button>
      </form>
    </details>
  );
}
