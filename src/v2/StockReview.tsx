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
  setupPreview,
  applySetup,
  type SetupFile,
  groupChange,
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
  const [portions, mark] = useState(i.batches.map(() => false));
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
            stock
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
                {u !== "portion" && (
                  <label>
                    <input
                      type="checkbox"
                      checked={portions[k]}
                      onChange={(ev) => {
                        onPick();
                        mark(
                          portions.map((x, j) =>
                            k === j ? ev.target.checked : x,
                          ),
                        );
                      }}
                    />
                    One prepared portion · use this batch together
                  </label>
                )}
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
                  {values[k] === "" && (
                    <small>
                      {u === "pcs"
                        ? "How many individual pieces remain? Count inside multipacks."
                        : u === "portion"
                          ? "How many portions remain?"
                          : "How much remains?"}
                    </small>
                  )}
                  Confirmed amount ({u})
                  <input
                    aria-label={"Confirmed amount (" + u + ")"}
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
                ? {
                    id: i.id,
                    amounts,
                    category,
                    unit: u,
                    selected,
                    sizes,
                    portions,
                    packageLabel:
                      u === plan?.unit ? plan?.packageLabel : undefined,
                  }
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
  focused,
  row,
  chosen,
  onPick,
}: {
  row: ReviewRow;
  hidden: boolean;
  focused: boolean;
  key?: string;
  chosen: boolean;
  onPick: (c?: Change) => void;
}) {
  const [loaded, load] = useState(false);
  const ready = groupChange(row, row.plan);
  return (
    <details
      hidden={hidden}
      open={focused && !hidden ? true : undefined}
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
          {ready
            ? ready.category +
              " · " +
              ready.amounts.reduce<number>((a, n) => a + n!, 0) +
              " " +
              ready.unit
            : row.blocked ||
              (row.plan
                ? (row.plan.batches.includes("check")
                    ? "Check remaining · "
                    : "Proposal · ") + row.plan.unit
                : row.issues.join(" · ") || "Check original")}
        </small>
      </summary>
      {ready && <small>{evidence(row, ready)}</small>}
      {(loaded || (focused && !hidden)) && (
        <>
          {!row.item.setupDate && row.issues.length > 0 && (
            <p>{row.issues.join(" · ")}</p>
          )}
          {!row.item.setupDate &&
            row.source.category?.toLowerCase() === "frozen" && (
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
function evidence(r: ReviewRow, c: Change) {
  return r.item.batches
    .map((b, k) => {
      const e = r.source.inventoryEntries[k];
      return (
        (b.quantity ?? "?") +
        " " +
        r.item.unit +
        " → " +
        c.amounts[k] +
        " " +
        c.unit +
        " · " +
        (e?.quantity ?? "?") +
        " " +
        (c.packageLabel || "packages") +
        (e?.amount ? " × " + e.amount + " " + e.unit : "") +
        " · " +
        b.location
      );
    })
    .join(" / ");
}
type Props = {
  repo?: import("./repository").Repository;
  s: State;
  save: (edit: Edit, message: string) => Promise<boolean>;
};
function describe(i: ReviewRow["item"]) {
  const sum = i.batches.reduce((a, b) => a + (b.quantity ?? 0), 0);
  const unknown = i.batches.some((b) => b.quantity === null);
  return (
    (unknown && !sum ? "?" : Number(sum.toFixed(6)) + (unknown ? " + ?" : "")) +
    " " +
    i.unit
  );
}
function Workspace({ s, save, repo }: Props) {
  const [draft, preview] = useState<SetupFile>();
  const setup = useMemo(
    () => (draft ? setupPreview(s, draft) : undefined),
    [s, draft],
  );
  const configured = s.items.filter((i) => i.setupDate);
  const pending = configured.filter((i) =>
    i.batches.some((b) => b.legacy && b.quantity === null),
  );
  const exceptions =
    setup?.changes.filter((x) => x.needs || x.after.category === "Other") ?? [];

  const rows = useMemo(() => reviewRows(s), [s]);
  const [plans, set] = useState(
      () =>
        new Map<string, Plan>(
          (repo?.reviewDraft?.read() ?? []).filter(
            ([id]) => !configured.some((i) => i.id === id),
          ),
        ),
    ),
    [picked, pick] = useState(new Map<string, Change>()),
    [raw, text] = useState(""),
    [note, say] = useState(""),
    [query, search] = useState(""),
    [generation, bump] = useState(0);
  const [busy, working] = useState(false);
  function load(input: string) {
    if (!input.trim()) return;
    try {
      if (input.length > 12000000) throw Error();
      const file = JSON.parse(input);
      if (file?.format === "shelfcontrol-setup") {
        const p = setupPreview(s, file);
        if (!p.changes.length) {
          preview(undefined);
          say(
            "Nothing to apply. Already set up, edited, reviewed or unmatched.",
          );
          return;
        }
        preview(file);
        say("");
        text("");
        openGroup(false);
        return;
      }
      const { result, skipped } = proposals(input, rows);
      if (!result.size) {
        say("No eligible matches. Existing proposals kept.");
        return;
      }
      preview(undefined);
      set(result);
      show("all");
      search("");
      skip([]);
      openGroup(false);
      working(true);
      void (repo?.reviewDraft?.write([...result]) ?? Promise.resolve())
        .catch(() =>
          say("Preview only. Could not save these proposals on this device."),
        )
        .finally(() => working(false));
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
      say(
        "Invalid proposal. Existing suggestions kept. Choose a correction JSON file or paste its contents.",
      );
    }
  }
  const [filter, show] = useState("all");
  const status = (r: ReviewRow) => {
    if (r.item.setupDate) return "setup";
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
  const ready = rows.flatMap((r) => {
    const c = groupChange(r, plans.get(r.item.id));
    return c ? [{ r, c }] : [];
  });
  const [index, step] = useState(0);
  const [exclude, skip] = useState<string[]>([]);
  const [grouped, openGroup] = useState(false);
  const eligible = ready.filter(({ c }) => !exclude.includes(c.id));

  const list = [...rows].sort(
    (a, b) =>
      Number(!!a.blocked) - Number(!!b.blocked) ||
      Number(plans.has(b.item.id)) - Number(plans.has(a.item.id)) ||
      Number(!!b.issues.length) - Number(!!a.issues.length),
  );
  const individual = list.filter(
    (r) =>
      plans.has(r.item.id) &&
      !r.blocked &&
      !ready.some((x) => x.r.item.id === r.item.id) &&
      r.item.name.toLowerCase().includes(query.toLowerCase()),
  );
  const current = Math.min(index, individual.length - 1);
  return (
    <>
      {configured.length > 0 && (
        <section>
          <b>Setup saved · {configured.length} items</b>
          <p>
            {pending.length} items need a physical count. In Inventory, open
            Review stock and choose a batch to resolve. Recorded amounts have
            not been physically checked.
          </p>
          <details>
            <summary>Physical counts needed · {pending.length}</summary>
            {pending.map((i) => (
              <p key={i.id}>
                {i.name} ·{" "}
                {
                  i.batches.filter((b) => b.legacy && b.quantity === null)
                    .length
                }{" "}
                to check · {i.unit}
              </p>
            ))}
          </details>
        </section>
      )}
      {!draft && !configured.length && (
        <p>
          Only unchanged imports are eligible. Check the physical count,
          especially opened bags. Leave uncertain items unselected. A proposal
          never changes stock by itself.
        </p>
      )}
      {!draft && plans.size > 0 && (
        <small>
          {rows.filter((r) => plans.has(r.item.id) && !r.blocked).length}{" "}
          remaining proposals · {ready.length} ready together ·{" "}
          {rows.filter((r) => plans.has(r.item.id) && !r.blocked).length -
            ready.length}{" "}
          need individual review
        </small>
      )}
      <details>
        <summary>Load correction JSON</summary>
        <label>
          Proposal file
          <input
            disabled={busy || !!picked.size}
            type="file"
            accept=".json,application/json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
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
          Or paste JSON below · files preview automatically
          <br /> <span>Paste proposal</span>
          <textarea
            aria-label="Paste proposal"
            value={raw}
            onChange={(e) => text(e.target.value)}
          />
        </label>
        <button
          disabled={busy || !!picked.size || !raw.trim()}
          onClick={() => load(raw)}
        >
          Preview corrections
        </button>
      </details>
      <p role="status">{note}</p>
      {setup && draft ? (
        <section>
          <b>Recommended setup · {draft.asOf}</b>
          <p>
            {setup.changes.length} items ·{" "}
            {setup.changes.filter((x) => x.needs).length} need physical counts ·{" "}
            {setup.skipped} skipped
          </p>
          <p>
            {
              setup.changes.filter(
                ({ before, after }) => before.category !== after.category,
              ).length
            }{" "}
            category changes ·{" "}
            {
              setup.changes.filter(
                ({ before, after }) => before.unit !== after.unit,
              ).length
            }{" "}
            unit changes
          </p>
          <small>
            Use recorded quantities only. Unknown amounts stay uncounted.
            Expired stock stays recorded but unavailable. This does not confirm
            a physical stocktake. Original records and prior edits stay intact.
          </small>
          {[exceptions, setup.changes].map((list, j) => (
            <details key={j}>
              <summary>
                {j ? "All proposed items" : "Check later"} · {list.length}
              </summary>
              {list.map(({ before, after, needs }) => (
                <section key={after.id}>
                  <b>{after.name}</b>
                  <small>
                    {before.category} · {describe(before)} → {after.category} ·{" "}
                    {describe(after)}
                  </small>
                  {after.batches.map((b, k) => (
                    <small key={b.id}>
                      {(b.legacy as { isOpened?: boolean })?.isOpened &&
                        "Opened · "}
                      {b.label || b.location} ·{" "}
                      {before.batches[k].quantity ?? "?"} {before.unit} →{" "}
                      {b.quantity ?? "?"} {after.unit} {b.packageLabel}{" "}
                      {b.retail?.size && retailText(b.retail)}{" "}
                      {b.expires && " · expires " + b.expires}
                    </small>
                  ))}
                  {!!needs && (
                    <small>Physical count needed · {needs} batches</small>
                  )}
                  {after.category === "Other" && <small>Check category</small>}
                </section>
              ))}
            </details>
          ))}
          <button
            className="primary"
            disabled={busy || !setup.changes.length}
            onClick={async () => {
              working(true);
              try {
                if (
                  await save(
                    (x) => applySetup(x, setup.revision, draft),
                    "Recommended setup saved",
                  )
                ) {
                  set(new Map());
                  preview(undefined);
                  show("all");
                  search("");
                  bump(generation + 1);
                  say(
                    "Saved locally. Check remaining quantities in Inventory.",
                  );
                }
              } finally {
                working(false);
              }
            }}
          >
            Apply recommended setup
          </button>
          <button disabled={busy} onClick={() => preview(undefined)}>
            Cancel setup
          </button>
        </section>
      ) : (
        <>
          {ready.length > 0 && !picked.size && (
            <>
              <button
                aria-expanded={grouped}
                onClick={() => openGroup(!grouped)}
              >
                Review together · {ready.length}
              </button>
              {grouped && (
                <section>
                  <p>
                    Check each line. One piece means one listed container when
                    shown. Untick anything uncertain. No stock changes until you
                    confirm.
                  </p>
                  {ready.map(({ r, c }) => (
                    <label key={c.id}>
                      <input
                        type="checkbox"
                        checked={!exclude.includes(c.id)}
                        onChange={(e) =>
                          skip(
                            e.target.checked
                              ? exclude.filter((x) => x !== c.id)
                              : [...exclude, c.id],
                          )
                        }
                      />
                      <span>
                        {r.item.name} · {r.item.category} → {c.category}
                        <small>{evidence(r, c)}</small>
                      </span>
                    </label>
                  ))}
                  <button
                    disabled={!eligible.length || busy}
                    onClick={async () => {
                      if (
                        await ask(
                          "I verified every included count, container and category. Apply " +
                            eligible.length +
                            " items? These reviews will be locked.",
                          "Apply verified group",
                        )
                      ) {
                        if (
                          await save(
                            (x) =>
                              applyReview(
                                x,
                                s.revision,
                                eligible.map((x) => x.c),
                              ),
                            "Group saved",
                          )
                        ) {
                          openGroup(false);
                          skip([]);
                          say(
                            eligible.length +
                              " reviewed. Skipped items are unchanged.",
                          );
                        }
                      }
                    }}
                  >
                    I checked these {eligible.length} items
                  </button>
                </section>
              )}
            </>
          )}
          <small>
            {rows.filter((r) => !r.blocked).length} pending ·{" "}
            {counts.filter((x) => x === "complete").length} complete ·{" "}
            {counts.filter((x) => x === "locked").length} locked
          </small>
          {plans.size > 0 && (
            <button
              onClick={() => {
                step(0);
                show("individual");
                search("");
                openGroup(false);
              }}
            >
              Check individually
            </button>
          )}
          <label>
            Review filter
            <select value={filter} onChange={(e) => show(e.target.value)}>
              {Object.entries({
                all: "All items",
                setup: "Recorded setup",
                individual: "Remaining individual proposals",
                partial: "Resume partial",
                check: "Needs checking",
                suggested: "Amounts suggested",
                complete: "Complete",
                locked: "Locked or skipped",
              }).map(([k, v]) => (
                <option key={k} value={k}>
                  {v} (
                  {k === "all"
                    ? rows.length
                    : k === "individual"
                      ? rows.filter((r) => plans.has(r.item.id) && !r.blocked)
                          .length - ready.length
                      : counts.filter((x) => x === k).length}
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
            onChange={(e) => {
              step(0);
              search(e.target.value);
            }}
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
          {picked.size > 0 && (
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
                      step(0);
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
          )}
          {filter === "individual" &&
            (individual.length ? (
              <div className="row">
                <button
                  disabled={current <= 0}
                  onClick={() => step(current - 1)}
                >
                  Previous
                </button>
                <span>
                  {current + 1} / {individual.length}
                </span>
                <button
                  disabled={current >= individual.length - 1}
                  onClick={() => step(current + 1)}
                >
                  Next
                </button>
              </div>
            ) : (
              <small>No remaining matches</small>
            ))}
          {list.map((r) => (
            <Entry
              focused={filter === "individual"}
              hidden={
                (filter === "individual"
                  ? individual[current]?.item.id !== r.item.id
                  : filter !== "all" && filter !== status(r)) ||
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
      )}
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
