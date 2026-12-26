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
  const rows = s.items.flatMap((i) =>
    i.batches
      .filter((b) => b.location === loc && !b.pending)
      .map((b) => ({ i, b })),
  );
  const done = new Set<string>();
  for (const e of s.events ?? [])
    if (typeof e.batchId === "string") {
      if ((e.op as { kind?: string })?.kind === "physical") done.add(e.batchId);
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
                  s.items.flatMap((i) => i.batches.map((b) => b.location)),
                ),
              ].map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
          {loc && (
            <>
              <p>
                {filled.length}/{rows.length} counted ·{" "}
                {filled.filter((x) => x.b.quantity === 0).length} verified zero
                · {rows.filter((x) => x.b.quantity === null).length} unknown.
                Pending preparation excluded. Counts persist across visits.
              </p>
              {rows.map(({ i, b }) => (
                <form
                  key={b.id + "-" + s.revision}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const n = Number(
                      new FormData(e.currentTarget).get("amount"),
                    );
                    void save(
                      Object.assign(
                        (x: State) => countBatch(x, i.id, b.id, n, s.revision),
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
                  }}
                >
                  <label>
                    {i.name} · {b.label} {b.retail?.brand} {b.retail?.size}{" "}
                    {b.retail?.unit} {b.expires} ·{" "}
                    {done.has(b.id) ? "Counted" : "Recorded"}{" "}
                    {b.quantity ?? "Unknown"} {i.unit}
                    <input
                      name="amount"
                      required
                      type="number"
                      min="0"
                      step="any"
                      placeholder="Actual amount including 0"
                    />
                  </label>
                  <button>Save count</button>
                </form>
              ))}
            </>
          )}
        </details>
      )}
    </>
  );
}
