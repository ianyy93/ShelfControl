import { useState } from "react";
import { ask } from "./Controls";
import { readStock, type CopyRow } from "./privateStock";
import type { Item } from "./domain";

export function PrivateImport({
  start,
}: {
  start: (items: Item[]) => Promise<void>;
}) {
  const [rows, set] = useState<CopyRow[]>([]),
    [selected, choose] = useState<string[]>([]),
    [error, warn] = useState(""),
    [original, remember] = useState(""),
    [paste, type] = useState(""),
    [busy, wait] = useState(false);
  function clear() {
    set([]);
    choose([]);
    remember("");
    warn("");
    type("");
  }
  function preview(text: string) {
    clear();
    try {
      if (new Blob([text]).size > 5000000) throw Error();
      const data = readStock(text);
      set(data);
      remember(text);
    } catch {
      warn(
        "Cannot read this file. Choose one household’s v1 inventory JSON, up to 5 MB and 1,000 items. Check the version and fields.",
      );
    }
  }
  function download() {
    const url = URL.createObjectURL(
      new Blob([original], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "ShelfControl-inventory.json";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  const picked = rows.filter((r) => selected.includes(r.item.id));
  const counts = (list: CopyRow[]) =>
    [
      "Batches " + list.reduce((n, r) => n + r.item.batches.length, 0),
      "Prices " + list.reduce((n, r) => n + r.prices, 0),
      "Activities " + list.reduce((n, r) => n + r.activity, 0),
    ].join(" · ");
  const summary =
    "Selected " +
    picked.length +
    " of " +
    rows.length +
    " · " +
    counts(picked) +
    " · To review " +
    picked.filter((r) => r.issues.length).length;
  return (
    <details>
      <summary>Test a private inventory copy</summary>
      <p>
        Choose one household’s stock JSON on your own device. Select only items
        you’re authorized to copy. After confirmation, the copy stays in this
        browser on this site. Use a private device. Clearing site data or
        changing browsers may lose edits. Keep your original file.
      </p>
      <small>
        No upload or live sync. Only stock, price and activity fields are saved.
        Omit personal details from labels, tags and store names. No shopping
        list, notes, accounts or credentials.
      </small>
      <details>
        <summary>File format</summary>
        Use a local JSON file with one household’s v1 items. Quantity counts
        packages. Only include amount and unit when the contents per package are
        known.
        <pre>
          {JSON.stringify(
            {
              format: "shelfcontrol-legacy-inventory",
              version: 1,
              items: [
                {
                  name: "Example peas",
                  category: "vegetables",
                  inventoryQuantity: 2,
                  inventoryEntries: [
                    {
                      quantity: 2,
                      amount: 500,
                      unit: "g",
                      location: "Freezer",
                    },
                  ],
                },
              ],
            },
            null,
            2,
          )}
        </pre>
      </details>
      <label>
        Household stock JSON
        <input
          type="file"
          accept=".json,application/json"
          disabled={busy}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            wait(true);
            clear();
            try {
              if (f.size > 5000000) throw Error();
              preview(await f.text());
            } catch {
              warn("Cannot open this file. Check the 5 MB limit.");
            } finally {
              wait(false);
            }
          }}
        />
      </label>
      <label>
        Paste inventory JSON
        <textarea
          autoComplete="off"
          spellCheck={false}
          autoCorrect="off"
          disabled={busy}
          value={paste}
          onChange={(e) => {
            clear();
            type(e.target.value);
          }}
        />
      </label>
      <button disabled={!paste.trim() || busy} onClick={() => preview(paste)}>
        Review pasted JSON
      </button>
      {error && <p role="alert">{error}</p>}
      {rows.length > 0 && (
        <>
          <p>
            {rows.length} items · {counts(rows)}
          </p>
          <button onClick={download}>Download original import file</button>
          <small>
            Downloads the entire original JSON, including unselected items and
            extra fields. Keep it private. Only selected items enter the test
            copy.
          </small>
          <p>
            Confirm all rows belong to the same household. Prices and activity
            are retained as original records, not new purchases. Unknown
            quantities are excluded from totals. After import, open History →
            Review stock/units to check proposed changes before applying them.
          </p>
          <button onClick={() => choose(rows.map((r) => r.item.id))}>
            Select all {rows.length} items
          </button>
          <button onClick={() => choose([])}>Clear selection</button>
          {rows.map((r) => {
            const { item: i, issues } = r;
            return (
              <section key={i.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={selected.includes(i.id)}
                    onChange={(e) =>
                      choose(
                        e.target.checked
                          ? [...selected, i.id]
                          : selected.filter((x) => x !== i.id),
                      )
                    }
                  />
                  {i.name}
                </label>
                <small>
                  {i.category} · {counts([r])}
                </small>
                {issues.length > 0 && <strong>{issues.join(" · ")}</strong>}
                {i.batches.map((b) => (
                  <p key={b.id}>
                    {b.label} {b.quantity ?? "Unknown"} {i.unit} · {b.location}{" "}
                    ·{" "}
                    {b.expires ? "Expires " + b.expires : "No confirmed expiry"}
                  </p>
                ))}
                <details>
                  <summary>Original stock & history</summary>
                  <pre>{JSON.stringify(i.legacy, null, 2)}</pre>
                </details>
              </section>
            );
          })}
          <p role="status">{summary}</p>
          <button
            disabled={!picked.length || busy}
            onClick={async () => {
              if (
                await ask(
                  "Save these selected records in this browser? " +
                    summary +
                    ". Anyone using this browser profile can see the copy. Your saved sample and live inventory stay unchanged.",
                  "Start private test",
                )
              ) {
                wait(true);
                try {
                  await start(picked.map((r) => r.item));
                } catch {
                  warn(
                    "Unable to save. Check storage or reload to see an existing copy.",
                  );
                  wait(false);
                }
              }
            }}
          >
            Review selection
          </button>
          <button onClick={clear}>Discard file</button>
        </>
      )}
    </details>
  );
}
