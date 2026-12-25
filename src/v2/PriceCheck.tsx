import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  groups,
  today,
  type State,
  type Item,
  type PurchaseLine,
} from "./domain";
import {
  advice,
  identity,
  priceBasis,
  priceHistory,
  quote,
  stats,
  type Series,
} from "./prices";

type Props = { s: State; item: Item; line?: PurchaseLine };
const basis = (g: Series) =>
  g.basis === "g" ? "100 g" : g.basis === "ml" ? "100 ml" : g.basis;
const money = (n: number) => n.toFixed(n < 0.1 ? 4 : 2);
function Chart({
  g,
  day,
  initial,
}: {
  key?: string;
  g: Series;
  day: string;
  initial?: number;
}) {
  const { last, typical, best } = stats(g.points, day);
  const [price, set] = useState(""),
    [qty, amount] = useState(""),
    [confirmed, confirm] = useState(false);
  const units =
    g.basis === "g"
      ? groups.Mass
      : g.basis === "ml"
        ? groups.Volume
        : [g.basis];
  const [u, change] = useState(g.count || g.basis);
  const comparison = price || qty ? quote(g, +price, +qty, u) : initial;
  const visible = g.points.slice(-12);
  const high = Math.max(...visible.map((p) => p.value));
  return (
    <>
      <small>
        {g.currency || "Currency unknown"} per {basis(g)} · {g.points.length}{" "}
        recorded · Last {last.date} at {last.store}
      </small>
      {g.unclear && (
        <small>
          Check these records first. Currency or package size is unspecified.
        </small>
      )}
      {(!g.unclear || confirmed) && (
        <>
          <div className="price-stats">
            {[
              ["Last", last.value],
              ["Typical", typical],
              ["Best", best],
            ].map(([k, n]) => (
              <div key={k}>
                <small>{k}</small>
                <b>{money(Number(n))}</b>
              </div>
            ))}
          </div>
          <div
            className="bars"
            role="img"
            aria-label={
              "Recent prices, oldest first. " +
              visible
                .map((p) => p.date + " " + p.store + " " + money(p.value))
                .join(". ")
            }
          >
            {visible.map((p, j) => (
              <span
                key={j}
                style={{ height: (100 * p.value) / high + "%" }}
                title={p.date + " · " + p.store + " · " + money(p.value)}
              />
            ))}
          </div>
          <small>
            {visible[0].date} → {last.date}
          </small>
        </>
      )}
      <details>
        <summary>Price records · newest first</summary>
        {[...g.points].reverse().map((p, j) => (
          <p key={j}>
            {p.date} · {p.store} · {money(p.value)} / {basis(g)}{" "}
            {p.deal && "· Deal"}
          </p>
        ))}
      </details>
      <b>Today’s offer</b>
      <div className="row">
        <label>
          Total {g.currency}
          <input
            type="number"
            step="any"
            min="0"
            value={price}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <label>
          Quantity
          <input
            type="number"
            step="any"
            min="0"
            value={qty}
            onChange={(e) => amount(e.target.value)}
          />
        </label>
        <label>
          Unit
          <select
            value={u}
            onChange={(e) => {
              change(e.target.value);
              amount("");
            }}
          >
            {[...(g.count ? [g.count] : []), ...units].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      </div>
      {g.unclear && (
        <label>
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => confirm(e.target.checked)}
          />
          I verified the same currency and comparable product and size for these
          prices.
        </label>
      )}
      <p role="status">
        {comparison !== undefined && Number.isFinite(comparison) && (
          <b>
            {!price && !qty ? "Draft" : "Offer"} · {money(comparison)} /{" "}
            {basis(g)}
            <br />
          </b>
        )}
        {advice(g, day, comparison, confirmed)}{" "}
        <small>
          {g.points.length} prices · {g.points[0].date} – {last.date} · Check
          stock separately.
        </small>
      </p>
      <small>
        Typical is the median. A difference of 10% or more flags a deal or a
        high price. This checks prices only. It doesn’t predict sales or change
        your list or stock.
      </small>
    </>
  );
}
function Panel({ s, item, line, close }: Props & { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const day = today(),
    { series, excluded } = priceHistory(s, item, day);
  const d = line && priceBasis(line, item);
  const matching =
    line && d
      ? series.find(
          (g) =>
            g.key ===
            JSON.stringify([
              identity(line),
              line.currency || "",
              d.basis,
              d.each ?? null,
              false,
            ]),
        )
      : undefined;
  const preferred =
    !line && item.requestedCode
      ? series.find((v) => v.code === item.requestedCode)
      : undefined;
  const [key, pick] = useState(
    matching?.key || preferred?.key || series[0]?.key,
  );
  const g = series.find((v) => v.key === key);
  return (
    <dialog
      aria-label="Price check"
      ref={ref}
      className="prices"
      onClose={close}
    >
      <div className="price-heading">
        <b>{item.name}</b>
        <button type="button" onClick={close}>
          Close
        </button>
      </div>
      {series.length > 1 && (
        <label>
          Compare like prices
          <select value={key} onChange={(e) => pick(e.target.value)}>
            {series.map((v) => (
              <option key={v.key} value={v.key}>
                {v.variant} · {v.currency || "Currency unknown"} / {basis(v)}
              </option>
            ))}
          </select>
        </label>
      )}
      {!line && item.requestedCode && g && item.requestedCode !== g.code && (
        <small>This is a different product from the one on your list.</small>
      )}
      {g ? (
        <>
          <p>{g.variant}</p>
          {line && g !== matching && (
            <small>
              No matching draft price. Check the product and enter an offer
              separately.
            </small>
          )}
          <Chart
            key={g.key}
            g={g}
            day={day}
            initial={g === matching ? d?.value : undefined}
          />
        </>
      ) : (
        <p>
          No comparable history yet. Record a dated price, currency and
          confirmed quantity to start.
        </p>
      )}
      {excluded > 0 && (
        <small>
          {excluded} records excluded. Missing or ambiguous dates, units or
          price quantities can’t be compared safely. See History for originals.
        </small>
      )}
    </dialog>
  );
}
export function Prices(props: Props) {
  const [open, show] = useState(false);
  return (
    <>
      <button type="button" onClick={() => show(true)}>
        Check price
      </button>
      {open &&
        createPortal(
          <Panel {...props} close={() => show(false)} />,
          document.body,
        )}
    </>
  );
}
