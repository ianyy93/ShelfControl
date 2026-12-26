import { VariantInput, retailText } from "./Variants";
import { ask } from "./Controls";
import type { Retail } from "./domain";
import { foundStock } from "./portable";
import { useState } from "react";
import type { Edit, State } from "./domain";
import { inspect, pack, type Portable, countBatch } from "./portable";

export function Transfer({
  s,
  save,
  house,
  local,
}: {
  s: State;
  save: (edit: Edit, message: string) => Promise<boolean>;
  house?: string;
  local?: () => Promise<State>;
}) {
  const [file, set] = useState<Portable>(),
    [note, msg] = useState(""),
    [loc, choose] = useState("");
  const [drafts, update] = useState<
    Record<string, { value: string; stamp: string; failed?: boolean }>
  >({});
  const [selected, pick] = useState(""),
    [variant, change] = useState<Retail>(),
    [warning, warn] = useState("");
  const item = s.items.find((i) => i.id === selected);
  const rows = s.items.flatMap((i) =>
    i.batches
      .filter((b) => (b.location || "Unassigned") === loc && !b.pending)
      .map((b) => ({ i, b })),
  );
  const done = new Set<string>();
  for (const e of s.events ?? [])
    if (typeof e.batchId === "string") {
      if (
        ["physical", "found"].includes(
          String((e.op as { kind?: string })?.kind),
        )
      )
        done.add(e.batchId);
      else done.delete(e.batchId);
    } else if (e.source) done.delete((e.before as { id: string }).id);
  const filled = rows.filter((x) => done.has(x.b.id));
  return (
    <>
      <details>
        <summary>Inventory transfer</summary>
        <p>
          Saved inventory and history only. Unsaved drafts and pending proposals
          stay here. Keep this unencrypted file private.
        </p>
        {local && (
          <button
            onClick={async () => {
              try {
                const f = await pack(await local());
                await inspect(JSON.parse(JSON.stringify(f)));
                const a = document.createElement("a");
                a.href = URL.createObjectURL(
                  new Blob([JSON.stringify(f)], { type: "application/json" }),
                );
                a.download = "Shelf-" + s.revision + ".json";
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 60000);
                msg(
                  "Check Downloads · revision " +
                    s.revision +
                    " · " +
                    f.digest.slice(0, 12),
                );
              } catch {
                msg(
                  "Cannot export. Keep this copy, reload and check transfer limits.",
                );
              }
            }}
          >
            Export current inventory
          </button>
        )}
        <label>
          Preview saved inventory
          <input
            type="file"
            accept=".json,application/json"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              set(undefined);
              msg("");
              if (!f) return;
              try {
                if (f.size > 790000) throw Error();
                const parsed = JSON.parse(await f.text());
                await inspect(parsed);
                set(parsed);
              } catch {
                msg("Invalid or damaged file. Nothing changed.");
              }
            }}
          />
        </label>
        <p role="status">{note}</p>
        {file && (
          <section>
            <b>Read-only copy · {file.state.items.length} items</b>
            <p>
              Source revision {file.state.revision} ·{" "}
              {file.state.purchases.length} purchases ·{" "}
              {file.digest.slice(0, 12)}
            </p>
            <details>
              <summary>Inspect saved batches</summary>
              {file.state.items.map((i) => (
                <p key={i.id}>
                  {i.name} · {i.category}{" "}
                  {i.batches.map((b) => (
                    <small key={b.id}>
                      {b.label} {b.location} · {b.quantity ?? "Unknown"}{" "}
                      {i.unit} · {b.expires}
                    </small>
                  ))}
                </p>
              ))}
            </details>
            {house && s.revision === 0 && !s.items.length && (
              <>
                <p>
                  Owner only. Confirm this is your household’s file. This copies
                  its saved records into empty household {house}.
                </p>
                <button
                  onClick={async () => {
                    if (
                      await save(
                        Object.assign(() => s, {
                          special: {
                            kind: "transfer",
                            revision: 0,
                            confirmHouse: house,
                            confirmDigest: file.digest,
                            file,
                          },
                        }),
                        "Imported saved inventory",
                      )
                    )
                      set(undefined);
                  }}
                >
                  Confirm import into this household
                </button>
              </>
            )}
            <button onClick={() => set(undefined)}>Close preview</button>
          </section>
        )}
      </details>
      {house && !!s.items.length && (
        <details>
          <summary>Count by location</summary>
          <label>
            Count location
            <select value={loc} onChange={(e) => choose(e.target.value)}>
              <option value="">Choose location</option>
              {[
                ...new Set(
                  s.items.flatMap((i) =>
                    i.batches.map((b) => b.location || "Unassigned"),
                  ),
                ),
              ].map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
          <details>
            <summary>Record found stock</summary>
            <p>
              For an additional batch only. If already listed, update its count
              below. No purchase or price will be added.
            </p>
            <label>
              Existing item
              <select
                value={selected}
                onChange={(e) => {
                  pick(e.target.value);
                  change(undefined);
                  warn("");
                }}
              >
                <option value="">Choose item</option>
                {[...s.items]
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} · {i.category} · {i.unit}
                    </option>
                  ))}
              </select>
            </label>
            {item && (
              <form
                key={item.id}
                onSubmit={async (e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const data = {
                    item: item.id,
                    unit: item.unit,
                    quantity: Number(f.get("quantity")),
                    location: String(f.get("location")).trim(),
                    label: String(f.get("label")),
                    expires: String(f.get("expiry")),
                    retail: variant,
                  };
                  try {
                    foundStock(s, s.revision, data);
                  } catch {
                    warn("Check quantity, unit, variant and location.");
                    return;
                  }
                  if (
                    !(await ask(
                      "Add a separate batch of " +
                        item.name +
                        " · " +
                        (retailText(variant) || "Unspecified variant") +
                        " · " +
                        data.quantity +
                        " " +
                        item.unit +
                        " at " +
                        data.location +
                        " " +
                        data.label +
                        " " +
                        data.expires +
                        "?",
                      "Confirm found stock",
                    ))
                  )
                    return;
                  if (
                    await save(
                      Object.assign(
                        (x: State) => foundStock(x, s.revision, data),
                        {
                          special: {
                            kind: "found",
                            revision: s.revision,
                            data,
                          },
                        },
                      ),
                      "Found stock saved",
                    )
                  ) {
                    pick("");
                    change(undefined);
                    choose(data.location);
                    warn("");
                  } else
                    warn(
                      "Check shared history and location before confirming again.",
                    );
                }}
              >
                <VariantInput
                  s={s}
                  l={{
                    itemId: item.id,
                    inventoryUnit: item.unit,
                    retail: variant,
                  }}
                  patch={(v) => change(v.retail)}
                />
                <label>
                  Found amount ({item.unit})
                  <input
                    required
                    name="quantity"
                    type="number"
                    min="0"
                    step="any"
                  />
                </label>
                <label>
                  Found location
                  <input required name="location" defaultValue={loc} />
                </label>
                <label>
                  Batch label
                  <input name="label" />
                </label>
                <label>
                  Optional expiry
                  <input type="date" name="expiry" />
                </label>
                <button>Review found stock</button>
                <p role="status">{warning}</p>
              </form>
            )}
          </details>
          {Object.keys(drafts).some((k) => !rows.some((r) => r.b.id === k)) && (
            <p role="status">
              Unsaved counts outside this location. Check for moved or removed
              batches.
            </p>
          )}
          {loc && (
            <>
              <p>
                Listed batches counted · {filled.length}/{rows.length} ·{" "}
                {filled.filter((x) => x.b.quantity === 0).length} verified zero
                · {rows.filter((x) => x.b.quantity === null).length} unknown.
                Pending preparation excluded. Counts persist across visits.
              </p>
              {rows.map(({ i, b }) => {
                const d = drafts[b.id],
                  stamp = JSON.stringify([
                    i.unit,
                    b,
                    s.events?.filter(
                      (e) =>
                        e.batchId === b.id ||
                        (e.before as { id?: string })?.id === b.id,
                    ).length ?? 0,
                  ]);
                const stale = d && (d.failed || d.stamp !== stamp);
                return (
                  <form
                    key={b.id}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!d?.value) return;
                      if (
                        stale &&
                        !(await ask(
                          "Check " +
                            i.name +
                            " at " +
                            loc +
                            ". Current quantity " +
                            (b.quantity ?? "unknown") +
                            " → " +
                            d.value +
                            " " +
                            i.unit +
                            "?",
                          "Confirm updated count",
                        ))
                      )
                        return;
                      const n = Number(d.value);
                      const ok = await save(
                        Object.assign(
                          (x: State) =>
                            countBatch(x, i.id, b.id, n, s.revision),
                          {
                            special: {
                              kind: "physical",
                              item: i.id,
                              batch: b.id,
                              quantity: n,
                              revision: s.revision,
                            },
                          },
                        ),
                        "Count saved",
                      );
                      update((old) => {
                        if (old[b.id] !== d) return old;
                        const next = { ...old };
                        if (ok) delete next[b.id];
                        else next[b.id] = { ...d, failed: true };
                        return next;
                      });
                    }}
                  >
                    <label>
                      {i.name} · {b.label} {b.retail?.brand} {b.retail?.size}{" "}
                      {b.retail?.unit} {b.expires} ·{" "}
                      {done.has(b.id) ? "Counted" : "Recorded"}{" "}
                      {b.quantity ?? "Unknown"} {i.unit}
                      <input
                        name="amount"
                        value={d?.value ?? ""}
                        onChange={(e) => {
                          const value = e.target.value;
                          update((old) => {
                            const next = { ...old };
                            if (value)
                              next[b.id] = {
                                ...old[b.id],
                                value,
                                stamp: old[b.id]?.stamp ?? stamp,
                              };
                            else delete next[b.id];
                            return next;
                          });
                        }}
                        required
                        type="number"
                        min="0"
                        step="any"
                        placeholder="Actual amount including 0"
                      />
                    </label>
                    {stale && (
                      <p role="alert">
                        Batch changed or save unconfirmed. Check the current
                        count and history before saving.
                      </p>
                    )}
                    <button>{stale ? "Review count" : "Save count"}</button>
                  </form>
                );
              })}
            </>
          )}
        </details>
      )}
    </>
  );
}
