import { useMemo, useState } from "react";
import {
  categories,
  knownUnit,
  type Edit,
  type State,
  type Category,
} from "./domain";
import { UnitSelect, ask } from "./Controls";
import { retailText } from "./Variants";
import {
  applyReview,
  printed,
  proposals,
  reviewRows,
  suggest,
  type Change,
  type ReviewRow,
  type Plan,
} from "./reconcile";

function Editor({
  row,
  onPick,
  chosen,
}: {
  row: ReviewRow;
  onPick: (c?: Change) => void;
  chosen: boolean;
}) {
  const { item: i, plan, source } = row;
  const partial = row.approved.length > 0;
  const [u, setUnit] = useState(partial ? i.unit : plan?.unit || i.unit);
  const [category, setCategory] = useState(
    partial ? i.category : plan?.category || i.category,
  );
  const [selected, select] = useState(
    i.batches.map((b) => !row.approved.includes(b.id)),
  );
  const initial = (target: string) =>
    i.batches.map((_, k) =>
      String(
        suggest(
          row,
          k,
          target,
          plan?.batches[k] ?? (plan ? "check" : "contents"),
        ) ?? "",
      ),
    );
  const [sizes, keepSize] = useState(
    i.batches.map(
      (_, k) =>
        !!source.inventoryEntries[k]?.packageSize ||
        (plan?.batches[k] === "packages" &&
          suggest(row, k, u, "packages") !== null),
    ),
  );
  const [values, change] = useState(() => initial(u));
  const amounts = values.map((v) => (v !== "" ? Number(v) : null));
  const ok =
    knownUnit(u) &&
    selected.some(Boolean) &&
    (u === i.unit || selected.every(Boolean)) &&
    amounts.every(
      (n, k) =>
        !selected[k] ||
        (n !== null &&
          n >= 0 &&
          n <= 1e8 &&
          (!["pack", "can"].includes(u) || Number.isSafeInteger(n))),
    );
  return (
    <>
      <small>
        Original · {source.category || "No category"} ·{" "}
        {source.inventoryQuantity ?? "?"} {source.unit || "packages"} · Now{" "}
        {i.category} / {i.unit}
      </small>
      <div className="row">
        <label>
          Category after
          <select
            disabled={partial}
            value={category}
            onChange={(e) => {
              onPick();
              setCategory(e.target.value as Category);
            }}
          >
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Stock unit after
          <UnitSelect
            disabled={partial}
            value={u}
            onChange={(e) => {
              onPick();
              setUnit(e.target.value);
              change(initial(e.target.value));
              keepSize(i.batches.map(() => false));
            }}
          />
        </label>
      </div>
      {i.batches.map((b, k) => {
        if (row.approved.includes(b.id))
          return (
            <p key={b.id}>
              ✓ Batch {k + 1} · {b.location} · {b.quantity} {i.unit} · Reviewed
            </p>
          );
        const e = source.inventoryEntries[k],
          v = printed(e, u);
        return (
          <section key={b.id}>
            <label>
              <input
                type="checkbox"
                checked={selected[k]}
                onChange={() => {
                  onPick();
                  select(selected.map((v, j) => (j === k ? !v : v)));
                }}
              />
              Batch {k + 1} · {b.label} {b.location} {b.expires}
            </label>
            <small>
              Recorded · {e?.quantity ?? "?"} × {e?.amount ?? "?"} {e?.unit}{" "}
              {e?.isOpened || e?.openedDate ? "· Opened" : ""}{" "}
              {v?.brand && " · " + v.brand}
            </small>
            {selected[k] ? (
              <>
                {v?.size && (
                  <label>
                    <input
                      type="checkbox"
                      checked={sizes[k]}
                      onChange={() => {
                        onPick();
                        keepSize(sizes.map((x, j) => (j === k ? !x : x)));
                      }}
                    />
                    Confirmed size · {retailText(v)} per {u}
                  </label>
                )}
                {plan?.batches[k] === "individual" && (
                  <strong>Verify each serving is one individual pack.</strong>
                )}
                <b>
                  {b.quantity ?? "?"} {i.unit} → {values[k] || "?"} {u}
                </b>
                <label>
                  Confirmed amount ({u})
                  <input
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    placeholder="Count or measure first"
                    value={values[k]}
                    onChange={(e) => {
                      onPick();
                      change(
                        values.map((v, j) => (j === k ? e.target.value : v)),
                      );
                    }}
                  />
                </label>
                {(["packages", "contents"] as const).map((method) => {
                  const n = suggest(row, k, u, method);
                  return (
                    n !== null && (
                      <button
                        key={method}
                        type="button"
                        onClick={() => {
                          onPick();
                          change(
                            values.map((v, j) => (j === k ? String(n) : v)),
                          );
                        }}
                      >
                        {method === "packages"
                          ? "Package count"
                          : "Count × contents"}{" "}
                        · {n} {u}
                      </button>
                    )
                  );
                })}
              </>
            ) : (
              <small>
                Skip · keep {b.quantity ?? "?"} {i.unit}
              </small>
            )}
          </section>
        );
      })}
      {u !== i.unit && !selected.every(Boolean) && (
        <p>Changing units requires every batch.</p>
      )}
      {ok && (
        <b>
          After ·{" "}
          {
            +amounts
              .reduce<number>(
                (a, n, j) =>
                  a + (selected[j] ? n! : (i.batches[j].quantity ?? 0)),
                0,
              )
              .toFixed(6)
          }{" "}
          {u}
          {i.batches.some((b, j) => !selected[j] && b.quantity === null)
            ? " + unknown"
            : ""}
        </b>
      )}
      <label>
        <input
          type="checkbox"
          disabled={!ok}
          checked={chosen}
          onChange={(e) =>
            onPick(
              e.target.checked
                ? { id: i.id, amounts, category, unit: u, selected, sizes }
                : undefined,
            )
          }
        />
        I checked the quantities, units and category
      </label>
    </>
  );
}
function Entry({
  hidden,
  row,
  chosen,
  onPick,
}: {
  row: ReviewRow;
  hidden: boolean;
  key?: string;
  chosen: boolean;
  onPick: (c?: Change) => void;
}) {
  const [loaded, load] = useState(false);
  return (
    <details
      hidden={hidden}
      onToggle={(e) => {
        if (e.currentTarget.open) load(true);
      }}
    >
      <summary>
        {row.item.name}
        <small>
          {chosen ? "Selected · " : ""}
          {row.approved.length > 0 &&
            !row.blocked &&
            row.approved.length +
              " of " +
              row.item.batches.length +
              " reviewed · "}
          {row.blocked ||
            (row.plan
              ? "Proposal · " + row.plan.unit
              : row.issues.join(" · ") || "Check original")}
        </small>
      </summary>
      {loaded && (
        <>
          {row.issues.length > 0 && <p>{row.issues.join(" · ")}</p>}
          {row.source.category?.toLowerCase() === "frozen" && (
            <small>
              Check the category. Frozen Breakfast and Frozen Entrées are
              separate. Raw ingredients keep their food category.
            </small>
          )}
          {!row.blocked && <Editor row={row} onPick={onPick} chosen={chosen} />}
          <details>
            <summary>Original evidence</summary>
            <pre>{JSON.stringify(row.source, null, 2)}</pre>
          </details>
        </>
      )}
    </details>
  );
}
type Props = {
  s: State;
  save: (edit: Edit, message: string) => Promise<boolean>;
};
function Workspace({ s, save }: Props) {
  const rows = useMemo(() => reviewRows(s), [s]);
  const [plans, set] = useState(new Map<string, Plan>()),
    [picked, pick] = useState(new Map<string, Change>()),
    [raw, text] = useState(""),
    [note, say] = useState(""),
    [query, search] = useState(""),
    [generation, bump] = useState(0);
  function load(input: string) {
    try {
      const { result, skipped } = proposals(input, rows);
      set(result);
      pick(new Map());
      bump(generation + 1);
      text("");
      say(
        result.size +
          " proposals · " +
          skipped +
          " skipped (edited, missing or ambiguous). Nothing applied.",
      );
    } catch {
      say("Invalid proposal. No changes made.");
    }
  }
  const [filter, show] = useState("all");
  const status = (r: ReviewRow) => {
    if (r.complete) return "complete";
    if (r.blocked) return "locked";
    if (r.approved.length) return "partial";
    const plan = plans.get(r.item.id);
    const u = plan?.unit ?? r.item.unit;
    return (plan || !r.issues.length) &&
      r.item.batches.every(
        (_, k) => suggest(r, k, u, plan?.batches[k] ?? "contents") !== null,
      )
      ? "suggested"
      : "check";
  };
  const counts = rows.map(status);
  const list = [...rows].sort(
    (a, b) =>
      Number(!!a.blocked) - Number(!!b.blocked) ||
      Number(plans.has(b.item.id)) - Number(plans.has(a.item.id)) ||
      Number(!!b.issues.length) - Number(!!a.issues.length),
  );
  return (
    <>
      <p>
        Only unchanged imports are eligible. Check the physical count,
        especially opened bags. Leave uncertain items unselected. A proposal
        never changes stock by itself.
      </p>
      <details>
        <summary>Load correction JSON</summary>
        <label>
          Proposal file
          <input
            disabled={!!picked.size}
            type="file"
            accept=".json,application/json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file)
                try {
                  if (file.size > 12000000) throw Error();
                  load(await file.text());
                } catch {
                  say("Cannot read proposal.");
                }
            }}
          />
        </label>
        <label>
          Paste proposal
          <textarea value={raw} onChange={(e) => text(e.target.value)} />
        </label>
        <button disabled={!!picked.size} onClick={() => load(raw)}>
          Preview corrections
        </button>
      </details>
      <p role="status">{note}</p>
      <small>
        {rows.filter((r) => !r.blocked).length} pending ·{" "}
        {counts.filter((x) => x === "complete").length} complete ·{" "}
        {counts.filter((x) => x === "locked").length} locked
      </small>
      <label>
        Review filter
        <select value={filter} onChange={(e) => show(e.target.value)}>
          {Object.entries({
            all: "All items",
            partial: "Resume partial",
            check: "Needs checking",
            suggested: "Amounts suggested",
            complete: "Complete",
            locked: "Locked or skipped",
          }).map(([k, v]) => (
            <option key={k} value={k}>
              {v} (
              {k === "all" ? rows.length : counts.filter((x) => x === k).length}
              )
            </option>
          ))}
        </select>
      </label>
      <input
        type="search"
        aria-label="Find imported item"
        placeholder="Find imported item"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      {picked.size > 0 && (
        <details>
          <summary>Selected items · {picked.size}</summary>
          {rows
            .filter((r) => picked.has(r.item.id))
            .map(({ item }) => {
              const c = picked.get(item.id)!;
              return (
                <p key={item.id}>
                  {item.name} · {c.category} ·{" "}
                  {c.amounts
                    .map((n, k) =>
                      c.selected[k] ? String(n) + " " + c.unit : "skip",
                    )
                    .join(", ")}
                </p>
              );
            })}
        </details>
      )}
      <div className="apply-review">
        <button
          className="primary"
          disabled={!picked.size}
          onClick={async () => {
            const changes = [...picked.values()];
            if (
              await ask(
                "Update " +
                  changes.length +
                  " checked items in this private copy? Skipped batches stay unchanged. Reviewed batches are locked. You can resume skipped batches in the same unit.",
                "Apply checked changes",
              )
            )
              if (
                await save(
                  (x) => applyReview(x, s.revision, changes),
                  "Stock review saved",
                )
              ) {
                pick(new Map());
                search("");
                say(
                  changes.length +
                    " reviewed. Other proposals are still available.",
                );
              }
          }}
        >
          Review changes · {picked.size}
        </button>
      </div>
      {list.map((r) => (
        <Entry
          hidden={
            (filter !== "all" && filter !== status(r)) ||
            !r.item.name.toLowerCase().includes(query.toLowerCase())
          }
          key={generation + r.item.id + ":" + r.approved.length}
          row={{ ...r, plan: plans.get(r.item.id) }}
          chosen={picked.has(r.item.id)}
          onPick={(v) => {
            const next = new Map(picked);
            if (v) next.set(r.item.id, v);
            else next.delete(r.item.id);
            pick(next);
          }}
        />
      ))}
    </>
  );
}
export function StockReview(props: Props) {
  const [loaded, load] = useState(false);
  return (
    <details
      className="stock-review"
      onToggle={(e) => {
        if (e.currentTarget.open) load(true);
      }}
    >
      <summary>Review stock/units</summary>
      {loaded && <Workspace {...props} />}
    </details>
  );
}
