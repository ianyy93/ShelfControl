import { Transfer } from "./Transfer";
import { Daily } from "./Daily";
import { Targets, SharedGoal } from "./Targets";
import { participates } from "./domain";
import { PrepSetting } from "./PrepChoice";
import { reviewRows } from "./reconcile";
import { StockReview } from "./StockReview";
import { candidates, confirmation } from "./matching";
import { Fragment, type ReactNode } from "react";
import { Prices } from "./PriceCheck";
import {
  inventoryRows,
  sorts,
  place,
  bought,
  type Sort,
  type Group,
  type Filter,
} from "./browse";
import {
  BatchActions,
  BatchGroups,
  BatchVariant,
  VariantInput,
  comparison,
  retailText,
  batchRetail,
} from "./Variants";
import { checkRetail, retailKey } from "./domain";
import { PrivateImport } from "./PrivateImport";
import { PrepChoice } from "./PrepChoice";
import type { RepoError, Repository } from "./repository";
const isAuthError = (e: unknown) => {
  if (!e || typeof e !== "object") return false;
  const err = e as RepoError & { code?: string };
  return (
    err.authError === true ||
    err.status === 401 ||
    err.status === 403 ||
    err.code === "permission-denied" ||
    err.code === "unauthenticated"
  );
};
import { UnitSelect, ask } from "./Controls";
import { Setting, Action, ListUnit } from "./Consume";
import {
  suggestAction,
  consumeSelected,
  shortcut,
  defaultPolicy,
  validateAction,
  convert,
  groups,
  knownUnit,
  unit as canonical,
} from "./domain";
import { Code, Process, Pricing, Units } from "./Tools";
import { market } from "./sample";
import { useEffect, useRef, useState } from "react";
import {
  ShoppingBasket,
  PackageOpen,
  ReceiptText,
  History,
} from "lucide-react";
import { sample, sampleReceipt, legacyExample } from "./sample";
import { transact } from "./storage";
import {
  bagCount,
  bagSizes,
  unit,
  categories,
  stock,
  recommendations,
  changeBatch,
  recordPurchase,
  receiptKey,
  receiptIssues,
  readiness,
  portions,
  usable,
  assistant,
  id,
  today,
  dryRun,
  editItem,
  type State,
  type Edit,
  type Item,
  type Purchase,
  type PurchaseLine,
} from "./domain";
import "./review.css";
const channel = new BroadcastChannel("shelf-sample");
const displayUnit = (n: number | null, u: string) =>
  n !== 1 && ["pack", "portion", "can"].includes(u) ? u + "s" : u;
const fmt = (n: number) => +n.toFixed(3);
const val = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
type Save = (
  edit: Edit,
  message?: string,
  actionKey?: string,
) => Promise<boolean>;
type PendingOp = {
  key: string;
  label: string;
  edit: Edit;
  signature: string;
};
const emptyState: State = {
  revision: -1,
  plannedMeals: 0,
  plannedSoups: 0,
  nextShop: today(),
  items: [],
  purchases: [],
  history: [],
};
const tabs = ["Shopping", "Inventory", "Record purchase", "History"];
export default function Review({
  repo,
  scanner,
  onAuthError,
  startCopy,
  endCopy,
}: {
  key?: string;
  repo?: Repository;
  scanner?: (file: File, s: State) => Promise<Purchase>;
  startCopy?: (items: Item[]) => Promise<void>;
  endCopy?: () => Promise<void>;
  onAuthError?: () => void;
} = {}) {
  const [ready, start] = useState(!repo);
  const [syncError, setSyncError] = useState("");
  const [pending, setPending] = useState<PendingOp | null>(null);
  const inFlightRef = useRef(false);
  const apply = (next: State) => {
    set((old: State) => (next.revision >= old.revision ? next : old));
    setSyncError("");
    start(true);
  };
  const failClosed = (message = "Access denied") => {
    repo?.clearPending?.();
    setPending(null);
    setSyncError("");
    set(emptyState);
    start(false);
    say(message);
    onAuthError?.();
  };

  const [buy, choosePurchase] = useState("");
  const [basket, mark] = useState<string[]>([]);
  const [s, set] = useState<State>(repo ? emptyState : sample),
    [tab, go] = useState(endCopy ? 1 : 0),
    [msg, say] = useState("");
  useEffect(() => {
    mark((old) =>
      old.filter((k) => s.items.some((i) => i.id === k && i.shopping > 0)),
    );
  }, [s]);
  useEffect(() => {
    if (!msg || !ready) return;
    const timeout = setTimeout(() => say(""), 4800);
    return () => clearTimeout(timeout);
  }, [msg, ready]);
  const save: Save = async (edit, message = "Saved", actionKey) => {
    if (inFlightRef.current) {
      say("Save in progress. Wait a moment before retrying.");
      return false;
    }
    if (repo && pending && (!actionKey || pending.signature !== actionKey)) {
      say(
        "Previous action outcome is uncertain. Retry it or check History before making another change.",
      );
      return false;
    }
    const opKey =
      repo && pending && actionKey && pending.signature === actionKey
        ? pending.key
        : id();
    const isRetry = !!(repo && pending && opKey === pending.key);
    inFlightRef.current = true;
    try {
      const next = repo
        ? isRetry && repo.retry
          ? await repo.retry(opKey)
          : await repo.commit(opKey, edit)
        : await transact(edit);
      if (repo) apply(next);
      else {
        set(next);
        channel.postMessage(1);
      }
      setPending(null);
      say(message);
      return true;
    } catch (e) {
      if (repo && isAuthError(e)) {
        failClosed("Access denied");
        return false;
      }
      const err = e as RepoError;
      if (repo && err.ambiguous) {
        setPending({
          key: opKey,
          label: message,
          edit,
          signature: actionKey || opKey,
        });
        say(err.message);
        return false;
      }
      if (isRetry && err.status !== 429) {
        setPending(null);
      }
      say(err.message || String(e));
      return false;
    } finally {
      inFlightRef.current = false;
    }
  };
  const retryPending = async () => {
    if (!pending) return;
    await save(pending.edit, pending.label, pending.signature);
  };
  const retrySync = async () => {
    if (!repo?.refresh) return;
    try {
      apply(await repo.refresh());
    } catch (e) {
      if (isAuthError(e)) failClosed("Access denied");
      else setSyncError((e as Error).message || "Sync unavailable.");
    }
  };
  useEffect(() => {
    if (repo)
      return repo.subscribe(
        apply,
        (e) => {
          if (isAuthError(e)) failClosed("Access denied");
          else {
            start(false);
            say(e.message);
          }
        },
        (e) => {
          if (!e) setSyncError("");
          else
            setSyncError(
              "Sync paused — connection or service limit issue. Unsaved drafts are preserved.",
            );
        },
      );
    const refresh = () =>
      transact()
        .then(set)
        .catch((e) => say(String(e)));
    refresh();
    channel.onmessage = refresh;
    return () => {
      channel.onmessage = null;
    };
  }, [repo]);
  // Long names and enlarged text should scroll away instead of covering the form.
  useEffect(() => {
    if (!ready) return;
    const sizes = new ResizeObserver((entries) => {
      for (const entry of entries)
        entry.target.classList.toggle(
          "tall",
          entry.target.getBoundingClientRect().height > 88,
        );
    });
    const update = () => {
      sizes.disconnect();
      document
        .querySelectorAll("main details[open] > summary")
        .forEach((el) => sizes.observe(el));
    };
    update();
    document.addEventListener("toggle", update, true);
    return () => {
      sizes.disconnect();
      document.removeEventListener("toggle", update, true);
    };
  }, [ready, tab, s]);
  if (!ready)
    return (
      <main role="status">
        {msg || syncError || "Connecting to household…"}
        {syncError && <button onClick={retrySync}>Retry sync</button>}
      </main>
    );
  return (
    <>
      <header>
        <strong>
          <img src="/shelf-192.png" width="42" alt="" /> ShelfControl
        </strong>
        <small>{repo?.label ?? "PRIVATE SAMPLE · Offline"}</small>
      </header>
      <main>
        {syncError && (
          <section className="banner" role="status">
            <p>{syncError}</p>
            <button type="button" onClick={() => void retrySync()}>
              Retry sync
            </button>
          </section>
        )}
        {pending && (
          <section className="banner" role="alert">
            <p>
              Outcome uncertain for: <b>{pending.label}</b>. Retrying reuses the
              exact operation key and command so it will not repeat. Check
              History before starting a new change.
            </p>
            <button type="button" onClick={() => void retryPending()}>
              Retry same action
            </button>
            <button
              type="button"
              onClick={async () => {
                await retrySync();
                go(3);
                scrollTo(0, 0);
              }}
            >
              Check History
            </button>
            <button
              type="button"
              onClick={() => {
                repo?.clearPending?.(pending.key);
                setPending(null);
              }}
            >
              Dismiss after checking
            </button>
          </section>
        )}
        <h1>{tabs[tab]}</h1>
        {tab === 1 && endCopy && s.items.some((i) => i.setupDate) && (
          <small>
            Recorded setup ·{" "}
            {
              s.items.filter(
                (i) =>
                  i.setupDate &&
                  i.batches.some((b) => b.legacy && b.quantity === null),
              ).length
            }{" "}
            items need a physical count. Open Review stock to resolve them.
          </small>
        )}
        {repo &&
          tab === 1 &&
          s.items.some(
            (i) => i.legacy && (i.category === "Other" || stock(i).unknown),
          ) && (
            <details className="review-legacy">
              <summary>Review imported items</summary>
              <small>
                Check the original data. Resolve unknown quantities on each
                batch only after confirming its unit.
              </small>
              {s.items
                .filter(
                  (i) =>
                    i.legacy && (i.category === "Other" || stock(i).unknown),
                )
                .map((i) => (
                  <details key={i.id}>
                    <summary>
                      {i.name} · {i.category}
                    </summary>
                    <pre>{JSON.stringify(i.legacy, null, 2)}</pre>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const category = val(
                          new FormData(e.currentTarget),
                          "category",
                        ) as Item["category"];
                        save(
                          editItem(
                            i.id,
                            "Reviewed category",
                            (x) => (x.category = category),
                          ),
                        );
                      }}
                    >
                      <label>
                        Confirmed category
                        <select name="category" defaultValue={i.category}>
                          {categories.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                      </label>
                      <button>Confirm category</button>
                    </form>
                  </details>
                ))}
            </details>
          )}
        {tab === 0 ? (
          <Shopping
            s={s}
            save={save}
            basket={basket}
            toggle={(k) =>
              mark((old) =>
                old.includes(k) ? old.filter((v) => v !== k) : [...old, k],
              )
            }
            purchase={(id) => {
              choosePurchase(id);
              go(2);
              scrollTo(0, 0);
            }}
          />
        ) : tab === 1 ? (
          <Inventory
            history={() => go(3)}
            privateMode={!!endCopy}
            s={s}
            save={save}
            purchase={(id) => {
              choosePurchase(id);
              go(2);
              scrollTo(0, 0);
            }}
          />
        ) : tab === 2 ? (
          <PurchaseForm
            initialItem={buy}
            privateMode={!!endCopy}
            scanPhoto={scanner}
            s={s}
            save={save}
            onPrep={() => {
              go(1);
              scrollTo(0, 0);
            }}
          />
        ) : (
          <>
            <Transfer
              s={s}
              save={save}
              house={repo?.house}
              local={repo?.savedCopy}
            />
            {startCopy && !repo && <PrivateImport start={startCopy} />}
            <div className="group">
              {endCopy && (
                <>
                  <h2>Private copy · this browser</h2>
                  <StockReview s={s} save={save} repo={repo} />
                  <p>
                    Saved locally in this browser. Nothing syncs to your
                    household.
                  </p>
                  <button
                    onClick={async () => {
                      if (
                        await ask(
                          "Delete this browser’s private test copy and all its edits? The original file and live household are unchanged.",
                          "Return to sample",
                        )
                      ) {
                        try {
                          await endCopy();
                        } catch {
                          say(
                            "Could not end the test. Reload to check the latest copy.",
                          );
                        }
                        scrollTo(0, 0);
                      }
                    }}
                  >
                    End private test
                  </button>
                  <h2>Original stock, prices & activity</h2>
                  {s.items
                    .filter((i) => i.legacy)
                    .map((i) => (
                      <details key={i.id}>
                        <summary>{i.name} · original records</summary>
                        <pre>{JSON.stringify(i.legacy, null, 2)}</pre>
                      </details>
                    ))}
                </>
              )}
              <h2>Receipts & prices</h2>
              {s.purchases.map((p) => (
                <details key={p.id}>
                  <summary>
                    {p.store} · {p.date}
                  </summary>
                  {p.lines.map((l) => (
                    <p key={l.id}>
                      {l.name} · {l.purchased} {l.purchaseUnit}
                      {l.packsPerBag
                        ? " × " +
                          l.packsPerBag +
                          " packs = " +
                          l.inventoryQuantity +
                          " packs"
                        : ""}{" "}
                      · {l.totalPrice?.toFixed(2) ?? "No price"}
                      <small>
                        {[l.variant, retailText(l.retail), comparison(l)]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </p>
                  ))}
                  <pre>{JSON.stringify(p, null, 2)}</pre>
                </details>
              ))}
              <details>
                <summary>Processing & consumption records</summary>
                <pre>{JSON.stringify(s.events || [], null, 2)}</pre>
              </details>
            </div>
            <div className="group">
              <h2>Activity</h2>
              {s.history
                .slice()
                .reverse()
                .map((h) => (
                  <details key={h.id}>
                    <summary>
                      {h.date} · {h.description}
                    </summary>
                    <pre>{JSON.stringify(h, null, 2)}</pre>
                  </details>
                ))}
            </div>
            {!repo && (
              <>
                <details>
                  <summary>Migration dry run · sample only</summary>Market
                  greens needs category and quantity review. Two packages have
                  no known weight.
                  <pre>{JSON.stringify(dryRun(legacyExample), null, 2)}</pre>
                </details>
                <button
                  onClick={async () => {
                    if (
                      (await ask(
                        "Discard sample edits and restore the original inventory?",
                        "Restore sample",
                      )) &&
                      (await save(
                        (x) => ({
                          ...structuredClone(sample),
                          revision: x.revision + 1,
                        }),
                        "Sample restored",
                      ))
                    ) {
                      go(1);
                      scrollTo(0, 0);
                    }
                  }}
                >
                  Reset sample
                </button>
              </>
            )}
          </>
        )}
      </main>
      {msg && (
        <button className="toast" role="status" onClick={() => say("")}>
          {msg} ×
        </button>
      )}
      <nav>
        {tabs.map((t, i) => {
          const Icon = [ShoppingBasket, PackageOpen, ReceiptText, History][i];
          return (
            <button
              key={t}
              aria-current={tab === i ? "page" : undefined}
              onClick={() => {
                choosePurchase("");
                go(i);
                say("");
                scrollTo(0, 0);
              }}
            >
              <Icon size={21} />
              {t}
            </button>
          );
        })}
      </nav>
    </>
  );
}
type Props = { s: State; save: Save };
function Shopping({
  s,
  save,
  basket,
  toggle,
  purchase,
}: Props & {
  basket: string[];
  toggle: (id: string) => void;
  purchase: (id: string) => void;
}) {
  const r = recommendations(s, today());
  const [categoryChoice, setCategory] = useState<Item["category"]>("Other"),
    [reset, resetForm] = useState(0);
  const [key, pick] = useState(s.items[0]?.id);
  const [newName, typeName] = useState("");
  const item = s.items.find((i) => i.id === key) ?? s.items[0];
  const add = (i: Item, n: number) =>
    save(
      editItem(i.id, "Listed", (x) => {
        if (x.shopping && x.shoppingUnit && x.shoppingUnit !== x.unit)
          throw Error("Review list unit");
        x.shoppingUnit = x.unit;
        x.shopping += n;
      }),
      "Added to list",
    );
  return (
    <>
      <div className="group">
        <h2>My list</h2>
        {s.items.some((i) => i.shopping > 0) ? (
          <small>
            Tick items in your cart. Record a purchase to update stock.
          </small>
        ) : (
          <small>No items on the list yet.</small>
        )}
        {s.items
          .filter((i) => i.shopping > 0)
          .map((i) => (
            <div className="list-row" key={i.id}>
              <label>
                <input
                  type="checkbox"
                  aria-label={"In cart: " + i.name}
                  checked={basket.includes(i.id)}
                  onChange={() => toggle(i.id)}
                />
              </label>
              <details>
                <summary>
                  {i.name}{" "}
                  {s.products?.find((x) => x.code === i.requestedCode)?.variant}{" "}
                  · {fmt(i.shopping)} {i.shoppingUnit || i.unit}
                  <small>
                    {basket.includes(i.id) ? "In cart · " : ""}
                    {available(i)}
                  </small>
                </summary>
                <Prices s={s} item={i} />
                <button onClick={() => purchase(i.id)}>Record item</button>
                <button
                  onClick={() =>
                    save(
                      editItem(i.id, "Removed from list", (x) => {
                        x.shopping = 0;
                        delete x.requestedCode;
                      }),
                    )
                  }
                >
                  Remove
                </button>
              </details>
            </div>
          ))}
        {item && (
          <form
            className="list-add"
            onSubmit={(e) => {
              e.preventDefault();
              add(item, +val(new FormData(e.currentTarget), "count"));
            }}
          >
            <label>
              Item
              <select
                aria-label="List item"
                value={key}
                onChange={(e) => pick(e.target.value)}
              >
                {s.items.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {item.unit}
              <input
                required
                type="number"
                name="count"
                min=".001"
                step="any"
                defaultValue="1"
              />
            </label>
            <button>Add</button>
          </form>
        )}
        {item && (
          <div className="stock-peek">
            <small>{available(item)}</small>
            <Prices s={s} item={item} />
          </div>
        )}
        <details>
          <summary>Add a new item to my list</summary>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget,
                f = new FormData(form),
                name = val(f, "name"),
                unit = val(f, "unit"),
                category = val(f, "cat") as Item["category"];
              if (
                await save((x) => {
                  if (
                    !name ||
                    !unit ||
                    x.items.some(
                      (i) => i.name.toLowerCase() === name.toLowerCase(),
                    )
                  )
                    throw Error("Choose a new name and unit");
                  const action = val(f, "action"),
                    consume =
                      action === "manual" || action === "whole"
                        ? action
                        : Number(action);
                  validateAction(consume, unit);
                  const entry: Item = {
                    consume,
                    name,
                    id: id(),
                    unit: canonical(unit),
                    category,
                    batches: [],
                    policy: defaultPolicy(category),
                    shopping: +val(f, "qty"),
                    reserve: 0,
                  };
                  return {
                    ...x,
                    items: [...x.items, entry],
                    revision: x.revision + 1,
                  };
                })
              ) {
                form.reset();
                typeName("");
                resetForm((x) => x + 1);
                setCategory("Other");
              }
            }}
          >
            <label>
              Name
              <input
                required
                name="name"
                value={newName}
                onChange={(e) => typeName(e.target.value)}
              />
            </label>
            {newName.trim() &&
              candidates(s, "", {
                name: newName,
                itemId: "",
                inventoryUnit: "",
              }).map((x, j) => (
                <button
                  key={j}
                  type="button"
                  onClick={(e) => {
                    pick(x.item.id);
                    typeName("");
                    e.currentTarget.closest("details")?.removeAttribute("open");
                    document
                      .querySelector<HTMLSelectElement>(".list-add select")
                      ?.focus();
                  }}
                >
                  Choose {x.item.name} · {retailText(x.retail) || x.item.unit}
                </button>
              ))}
            <label>
              Category
              <select
                name="cat"
                defaultValue="Other"
                onChange={(e) =>
                  setCategory(e.target.value as Item["category"])
                }
              >
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Quantity
              <input
                name="qty"
                type="number"
                step="any"
                min=".001"
                required
                defaultValue="1"
              />
            </label>
            <div key={reset}>
              <ListUnit category={categoryChoice} />
            </div>
            <button>Add new</button>
          </form>
        </details>
      </div>
      <details className="meal-plan">
        <summary>
          Meal plan · {s.plannedMeals} meals · {s.nextShop}
        </summary>
        <form
          className="hero"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            save((x) => ({
              ...x,
              revision: x.revision + 1,
              nextShop: val(f, "date"),
              plannedMeals: +val(f, "meals"),
              plannedSoups: +val(f, "soups"),
            }));
          }}
        >
          <label>
            Next shop
            <input name="date" type="date" required defaultValue={s.nextShop} />
          </label>
          <label>
            Meals
            <input
              name="meals"
              type="number"
              required
              min="0"
              defaultValue={s.plannedMeals}
            />
          </label>
          <label>
            Soups
            <input
              name="soups"
              type="number"
              required
              min="0"
              defaultValue={s.plannedSoups}
            />
          </label>
          <button>Update plan</button>
        </form>
      </details>
      <div className="group">
        <h2>Suggestions</h2>
        <Targets s={s} save={save} />
        {r.shared.map((goal) => (
          <SharedGoal key={goal.target.category} goal={goal} add={add} />
        ))}
        {r.weekly.map((w) => (
          <section key={w.category}>
            <b>{w.category}</b>
            <p>
              Estimated coverage · {fmt(w.meals)} meals covered ·{" "}
              {w.pending || w.unknown
                ? "Check preparation and estimates first"
                : fmt(w.gap) + " more needed"}
            </p>
            {w.pending && (
              <p>Review pending preparation before shopping. Yield unknown.</p>
            )}
            {!w.pending &&
              w.gap > 0 &&
              s.items
                .filter(
                  (i) => i.category === w.category && i.policy === "weekly",
                )
                .map((i) => (
                  <button key={i.id} onClick={() => add(i, 1)}>
                    + {i.name} · 1 {i.unit}
                  </button>
                ))}
          </section>
        ))}
        {r.reserves.map(({ item: i, gap, quantity, unknown }) => (
          <details open key={i.id}>
            <summary>
              <span>
                {i.name}
                <small>
                  {fmt(quantity)} of {i.reserve} {i.unit} in reserve{" "}
                  {unknown > 0 && "· Check unknown stock"}
                </small>
              </span>
            </summary>
            {unknown ? (
              <small>Check quantity before adding</small>
            ) : i.shopping >= gap ? (
              <small>On list</small>
            ) : (
              <button
                onClick={() =>
                  save(
                    editItem(i.id, "Reserve listed", (x) => {
                      x.shopping = Math.max(x.shopping, gap);
                    }),
                  )
                }
              >
                + {fmt(gap - i.shopping)}
              </button>
            )}
          </details>
        ))}
      </div>
      <div className="group">
        <h2>Set aside for {s.plannedSoups} soups</h2>
        {r.soups.map(({ item, batch }) => (
          <p key={batch.id}>
            {item.name} · {batch.quantity ?? "?"} {item.unit}
          </p>
        ))}
      </div>
      <div className="group">
        <h2>Expiry through {s.nextShop}</h2>
        {r.expiring.map(({ item, batch }) => (
          <p key={batch.id}>
            {item.name} · {batch.label} {batch.expires}{" "}
            {batch.expires! < today() && "· Expired"}
          </p>
        ))}
      </div>
    </>
  );
}
const suggestionNames = {
  weekly: "Weekly meal plan",
  reserve: "Keep minimum stock",
  manual: "Buy as needed",
} satisfies Record<Item["policy"], string>;

function SuggestionSettings({
  shared,
  item,
  save,
}: {
  key?: string;
  shared?: "stock" | "meals" | "off";
  item: Item;
  save: Save;
}) {
  const [policy, setPolicy] = useState(item.policy);
  const weekly = policy === "weekly";
  const manual = policy === "manual";
  const estimates = weekly || shared === "meals";
  return (
    <form
      className="suggestion-settings"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        save(
          editItem(item.id, "Updated planning", (x) => {
            x.policy = policy;
            // Inactive settings stay on the item for a later switch back.
            if (!manual) x.reserve = +val(f, "reserve");
            if (estimates)
              x.mealsPerUnit = val(f, "rate") ? +val(f, "rate") : undefined;
          }),
        );
      }}
    >
      <label>
        Shopping suggestions
        <select
          name="policy"
          value={policy}
          onChange={(e) => setPolicy(e.target.value as Item["policy"])}
        >
          {Object.entries(suggestionNames).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <small aria-live="polite">
        {shared ? (
          "This item contributes to a shared target. Its personal minimum is paused. Uncheck it under Shopping → Category targets to use its own minimum."
        ) : weekly ? (
          <>
            Meal coverage combines weekly items across the {item.category}{" "}
            category. Batch estimates override the per-unit estimate. Without
            either, coverage is unknown. A minimum sets aside this item only and
            suggests a top-up if it runs low.
          </>
        ) : manual ? (
          "No restock suggestions, even when empty. Add this item yourself."
        ) : (
          "Suggest a top-up when this item falls below its minimum. Other items in the category don’t count. Set 0 to turn off top-ups."
        )}
        {!manual && " You decide what goes on the list."}
      </small>
      <label hidden={!estimates}>
        Estimated meals per {item.unit} (optional)
        <input
          name="rate"
          type="number"
          min="0"
          max="100000000"
          step="any"
          disabled={!estimates}
          defaultValue={item.mealsPerUnit}
        />
      </label>
      <label hidden={manual}>
        Item minimum ({item.unit}){weekly && " · optional"}
        <input
          name="reserve"
          type="number"
          min="0"
          max="100000000"
          step="any"
          disabled={manual}
          required={!weekly && !manual}
          defaultValue={item.reserve}
        />
      </label>
      <button>Save suggestions</button>
    </form>
  );
}

function available(i: Item) {
  const p = portions(i, today());
  if (
    p.all &&
    i.batches.every(
      (b) => usable(b, today()) && !b.pending && b.quantity !== null,
    )
  )
    return p.label + " (" + p.amount + " " + i.unit + ")";
  if (
    i.batches.some(
      (b) => b.pending || !usable(b, today()) || b.quantity === null,
    )
  )
    return readiness(i);
  const n = stock(i, today());
  return (
    "On hand · " +
    (n.unknown && !n.quantity
      ? "Unknown"
      : fmt(n.quantity) +
        " " +
        displayUnit(n.quantity, i.unit) +
        (n.unknown ? " + unknown" : ""))
  );
}
function pref(key: string) {
  try {
    return localStorage.getItem("shelf.view." + key) || "";
  } catch {
    return "";
  }
}
function remember(key: string, v: string) {
  try {
    localStorage.setItem("shelf.view." + key, v);
  } catch {
    /* Optional device preference */
  }
}
function StockEntry({ children }: { children: ReactNode[] }) {
  const [loaded, load] = useState(false);
  return (
    <details
      className="stock-entry"
      onClickCapture={() => load(true)}
      onToggle={(e) => {
        if (e.currentTarget.open) load(true);
      }}
    >
      {children[0]}
      {loaded && children.slice(1)}
    </details>
  );
}
function Inventory({
  history,
  privateMode,
  s,
  save,
  purchase,
}: Props & {
  history: () => void;
  privateMode: boolean;
  purchase: (id: string) => void;
}) {
  const [cat, C] = useState(""),
    [loc, L] = useState(""),
    [group, G] = useState<Group>(() =>
      pref("group") === "location" ? "location" : "category",
    ),
    [sort, S] = useState<Sort>(() =>
      Object.hasOwn(sorts, pref("sort")) ? (pref("sort") as Sort) : "standard",
    ),
    [filter, F] = useState<Filter>("all"),
    [search, Q] = useState("");
  const [more, expand] = useState(false);
  const [showEmpty, showZeros] = useState(false);
  const [day, setDay] = useState(today);
  useEffect(() => {
    const refresh = () => setDay(today());
    const timer = setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const [queue, toggleQueue] = useState(false);
  const inbox = privateMode
    ? reviewRows(s).filter(
        (r) =>
          !r.complete && !r.blocked && (r.issues.length || r.approved.length),
      )
    : [];
  const tasks = s.items
    .map((i) => {
      const reasons = new Set<string>();
      for (const b of i.batches) {
        if (!usable(b, day)) reasons.add("Expired");
        else if (
          b.expires &&
          Date.parse(b.expires) - Date.parse(day) <= 604800000
        )
          reasons.add("Due soon");
        if (b.pending) reasons.add("Prepare");
        if (b.quantity === null)
          reasons.add(
            i.setupDate && b.legacy
              ? "Physical count needed"
              : "Check quantity",
          );
        if (
          !b.pending &&
          usable(b, day) &&
          !i.mealsPerUnit &&
          b.mealEstimate === undefined &&
          (i.policy === "weekly" ||
            s.targets?.some(
              (t) => participates(i, t) && t.mode === "meals" && !t.rate,
            ))
        )
          reasons.add("Estimate meals");
      }
      return { i, reasons };
    })
    .filter((x) => x.reasons.size);
  const rows = inventoryRows(s, {
    group,
    sort,
    filter,
    day,
    category: cat,
    location: loc,
    search,
    showEmpty,
  });
  const dates = new Map(s.purchases.map((p) => [p.id, p.date]));
  const scoped = group === "location" || !!loc || filter !== "all";
  const matches = new Set(rows.flatMap((r) => r.shown.map((b) => b.id)));
  const locations = Array.from(
    new Set(s.items.flatMap((i) => i.batches.map(place))),
  );
  return (
    <>
      <button aria-expanded={queue} onClick={() => toggleQueue(!queue)}>
        Review stock ·{" "}
        {
          new Set([...tasks.map((x) => x.i.id), ...inbox.map((r) => r.item.id)])
            .size
        }{" "}
        items
      </button>
      {queue && (
        <div>
          {inbox.length > 0 && (
            <button onClick={history}>
              Review imported units & categories in History · {inbox.length}
            </button>
          )}
          {tasks.map(({ i, reasons }) => (
            <button
              key={i.id}
              onClick={() => {
                F("all");
                C("");
                L("");
                Q(i.name);
                showZeros(true);
                toggleQueue(false);
                requestAnimationFrame(() => {
                  const d = Array.from(
                    document.querySelectorAll<HTMLDetailsElement>(
                      ".stock-entry",
                    ),
                  ).find((x) =>
                    x.querySelector("summary")?.textContent?.includes(i.name),
                  );
                  if (d) {
                    d.open = true;
                    d.scrollIntoView({ block: "center" });
                  }
                });
              }}
            >
              {i.name} · {[...reasons].join(", ")}
            </button>
          ))}
        </div>
      )}
      <div className="browse">
        <div className="row">
          <select
            aria-label="Group inventory"
            value={group}
            onChange={(e) => {
              G(e.target.value as Group);
              remember("group", e.target.value);
            }}
          >
            <option value="category">By category</option>
            <option value="location">By location</option>
          </select>
          <select
            aria-label="Sort inventory"
            value={sort}
            onChange={(e) => {
              S(e.target.value as Sort);
              remember("sort", e.target.value);
            }}
          >
            {Object.entries(sorts).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div className="filters">
          {(["all", "expired", "soon"] as const).map((f, j) => (
            <button
              key={f}
              aria-pressed={filter === f}
              onClick={() => F(f === filter ? "all" : f)}
            >
              {["All", "Expired", "Next 7 days"][j]}
            </button>
          ))}
        </div>
        <div className="lookup">
          <input
            aria-label="Search inventory"
            placeholder="Find an item"
            type="search"
            value={search}
            onChange={(e) => Q(e.target.value)}
          />
          <button aria-expanded={more} onClick={() => expand(!more)}>
            Filters
            {cat || loc || filter === "empty" || filter === "unknown"
              ? " •"
              : ""}
          </button>
        </div>
        <label>
          <input
            type="checkbox"
            checked={showEmpty}
            onChange={(e) => showZeros(e.target.checked)}
          />
          Show out of stock
        </label>
        {more && (
          <>
            {" "}
            <div className="row">
              <select
                aria-label="Category"
                value={cat}
                onChange={(e) => C(e.target.value)}
              >
                <option value="">All categories</option>
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <select
                aria-label="Location"
                value={loc}
                onChange={(e) => L(e.target.value)}
              >
                <option value="">All locations</option>
                {locations.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </div>
            <div className="filters">
              <button
                aria-pressed={filter === "unknown"}
                onClick={() => F(filter === "unknown" ? "all" : "unknown")}
              >
                Expiry unknown
              </button>
              <button
                aria-pressed={filter === "empty"}
                onClick={() => F(filter === "empty" ? "all" : "empty")}
              >
                Out of stock
              </button>
            </div>
          </>
        )}
        {scoped && (
          <small>
            {group === "location" ? "Stock at each location. " : ""}
            {filter === "soon"
              ? "Today and the next six days in Toronto. "
              : ""}
            {[cat, loc, filter === "unknown" ? "Expiry unknown" : ""]
              .filter(Boolean)
              .join(" · ")}{" "}
            Only matching batches are shown.
          </small>
        )}
        {(cat || loc || filter !== "all" || search) && (
          <button
            onClick={() => {
              F("all");
              C("");
              L("");
              Q("");
            }}
          >
            Clear filters
          </button>
        )}
      </div>
      {!rows.length && <p>No matching stock.</p>}
      {s.items.some((i) =>
        i.batches.some((b) => matches.has(b.id) && b.pending),
      ) && (
        <section>
          <h2>Pending preparation</h2>
          {s.items.map((i) =>
            i.batches
              .filter((b) => matches.has(b.id) && b.pending)
              .map((b) => (
                <div key={b.id}>
                  {b.quantity ?? "?"} {i.unit} {i.name} →{" "}
                  {s.items.find((x) => x.id === b.pending)?.name}
                  <Process {...{ s, save, i, b }} />
                </div>
              )),
          )}
        </section>
      )}
      {rows.map(
        ({ item: i, shown, heading, status, warning, unresolved }, index) => {
          const a = stock({ ...i, batches: shown });
          const prepared = portions({ ...i, batches: shown }, day);
          const pick = shown.length === 1 ? shown[0] : undefined;
          const quick =
            pick &&
            !pick.tags.includes("soup") &&
            !batchRetail(pick) &&
            !pick.code
              ? shortcut(i, pick)
              : undefined;
          return (
            <Fragment key={JSON.stringify([group, heading, i.id])}>
              {rows[index - 1]?.heading !== heading && (
                <h2 className="inventory-title">{heading}</h2>
              )}
              <StockEntry>
                <summary>
                  <span>
                    {i.name}{" "}
                    <b>
                      {unresolved || (a.unknown && !a.quantity) ? (
                        "Needs review"
                      ) : (
                        <>
                          {prepared.all && prepared.label + " ("}
                          <span>
                            {fmt(prepared.all ? prepared.amount : a.quantity)}{" "}
                            {displayUnit(
                              prepared.all ? prepared.amount : a.quantity,
                              i.unit,
                            )}
                          </span>
                          {prepared.all
                            ? ")"
                            : prepared.count > 0
                              ? " · " + prepared.label + " prepared"
                              : ""}
                          {a.unknown > 0 && " + unknown"}
                        </>
                      )}
                    </b>
                    {shown.some(
                      (b) =>
                        b.pending || !usable(b, day) || b.quantity === null,
                    ) && (
                      <small>{readiness({ ...i, batches: shown }, day)}</small>
                    )}
                    <small className={warning ? "due" : ""}>{status}</small>
                  </span>
                  {pick && quick && (
                    <button
                      className="quick-use"
                      aria-label={quick.text + " · " + i.name}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        save(
                          consumeSelected(i, pick),
                          "Used " +
                            quick.quantity +
                            " " +
                            i.unit +
                            " · " +
                            i.name,
                          "consume:" +
                            i.id +
                            ":" +
                            pick.id +
                            ":" +
                            quick.quantity,
                        );
                      }}
                    >
                      {quick.text.replace("Use ", "Use now · ")}
                    </button>
                  )}
                  <Daily i={i} shown={shown} purchase={purchase} save={save} />
                  <small>
                    {i.category} ·{" "}
                    {s.targets?.some((t) => participates(i, t))
                      ? "Category target"
                      : suggestionNames[i.policy]}
                  </small>
                </summary>
                <Prices item={i} s={s} />
                {scoped && (
                  <small>
                    Showing {shown.length} of {i.batches.length} batches ·{" "}
                    {heading}
                  </small>
                )}
                {i.unit === "portion" && (
                  <small>One prep bag counts as one portion.</small>
                )}
                <BatchGroups
                  s={s}
                  i={i}
                  loc={loc}
                  scoped={shown}
                  render={(b, compact, brand) => (
                    <section key={b.id}>
                      <b>
                        {b.quantity === null ? "Unknown" : fmt(b.quantity)}{" "}
                        {displayUnit(b.quantity, i.unit)}
                        {brand && " · " + brand}
                        {b.label
                          ? " · " + b.label
                          : !compact && !brand && " · Loose stock"}
                      </b>
                      <small>
                        {(b.legacy as { isOpened?: boolean } | undefined)
                          ?.isOpened === true && "Opened · "}
                        {b.pending && "Pending · "}
                        {b.prepared &&
                          !b.pending &&
                          i.unit !== "portion" &&
                          "One portion · "}
                        {b.packageLabel && "1 pc = 1 " + b.packageLabel + " · "}
                        {b.cost !== undefined && (
                          <>
                            Average ≈ {b.currency}{" "}
                            {(
                              Math.round((b.cost + Number.EPSILON) * 100) / 100
                            ).toFixed(2)}
                            /{i.unit} ·{" "}
                          </>
                        )}
                        {place(b)} {b.tags.includes("soup") && "· Soup"}{" "}
                        {bought(b, dates) && "· Bought " + bought(b, dates)}{" "}
                        {b.expires && "· Expires " + b.expires}
                      </small>
                      {b.quantity === null && (
                        <p>
                          {i.setupDate && b.legacy
                            ? "Physical count needed · Enter the remaining amount, including zero, in "
                            : "Needs review · Enter the actual amount in "}
                          {i.unit}.
                        </p>
                      )}
                      {shortcut(i, b) && (
                        <button
                          className="primary"
                          onClick={() =>
                            save(
                              consumeSelected(i, b),
                              "Used " +
                                shortcut(i, b)!.quantity +
                                " " +
                                i.unit +
                                " · " +
                                i.name,
                              "consume:" +
                                i.id +
                                ":" +
                                b.id +
                                ":" +
                                shortcut(i, b)!.quantity,
                            )
                          }
                        >
                          {shortcut(i, b)!.text}
                        </button>
                      )}
                      <BatchActions compact={compact}>
                        {!b.pending && <Process {...{ s, save, i, b }} />}
                        <form
                          key={JSON.stringify(b)}
                          onSubmit={(e) => {
                            e.preventDefault();
                            const f = new FormData(e.currentTarget),
                              kind = (
                                e.nativeEvent as SubmitEvent
                              ).submitter?.getAttribute("value"),
                              quantity =
                                kind === "resolve" && !val(f, "amount")
                                  ? NaN
                                  : +val(f, "amount"),
                              location = val(f, "place") || "Unassigned",
                              label = val(f, "label");
                            if (kind === "discard")
                              return void save(
                                (x) => {
                                  if (
                                    x.revision !== s.revision ||
                                    !f.has("discard")
                                  )
                                    throw Error(
                                      "Check discard and review the current batch first.",
                                    );
                                  return changeBatch(x, i.id, b.id, {
                                    kind: "discard",
                                  });
                                },
                                "Discarded · " + i.name,
                                "discard:" + b.id + ":" + s.revision,
                              );
                            const adjust = f.has("adjust")
                              ? Math.min(
                                  i.shopping,
                                  convert(
                                    quantity,
                                    i.unit,
                                    i.shoppingUnit || i.unit,
                                  ) ?? 0,
                                )
                              : undefined;
                            if (kind === "save")
                              return void save(
                                editItem(i.id, "Updated batch", (x) => {
                                  const current = x.batches.find(
                                    (y) => y.id === b.id,
                                  )!;
                                  if (
                                    JSON.stringify(current) !==
                                    JSON.stringify(b)
                                  )
                                    throw Error("Batch changed. Review again.");
                                  if (f.has("brand")) {
                                    const next = {
                                      brand: val(f, "brand") || undefined,
                                      size: val(f, "retailSize")
                                        ? +val(f, "retailSize")
                                        : undefined,
                                      unit: val(f, "retailUnit") || undefined,
                                    };
                                    checkRetail(next);
                                    if (
                                      retailKey(next) !==
                                      retailKey(batchRetail(b))
                                    )
                                      current.retail = next;
                                  }
                                  Object.assign(current, {
                                    prepared: f.has("prepared"),
                                    location,
                                    label,
                                    expires:
                                      b.expires &&
                                      (b.parent || !usable(b, day)) &&
                                      (!val(f, "expiry") ||
                                        val(f, "expiry") > b.expires)
                                        ? b.expires
                                        : val(f, "expiry"),
                                    tags: [
                                      ...b.tags.filter((t) => t !== "soup"),
                                      ...(f.has("soup") ? ["soup"] : []),
                                    ],
                                    mealEstimate: val(f, "estimate")
                                      ? +val(f, "estimate")
                                      : undefined,
                                  });
                                }),
                              );
                            const batchAction =
                              kind === "split"
                                ? { kind, quantity, location, label }
                                : kind === "resolve"
                                  ? { kind, quantity, unit: i.unit, adjust }
                                  : {
                                      kind: "consume",
                                      quantity:
                                        kind === "all" ? null : quantity,
                                    };
                            save(
                              (x) => {
                                const latest = x.items
                                  .find((item) => item.id === i.id)
                                  ?.batches.find((row) => row.id === b.id);
                                if (
                                  JSON.stringify(latest) !== JSON.stringify(b)
                                )
                                  throw Error("Batch changed. Review again.");
                                if (
                                  adjust !== undefined &&
                                  x.revision !== s.revision
                                )
                                  throw Error("List changed. Review again.");
                                return changeBatch(
                                  x,
                                  i.id,
                                  b.id,
                                  batchAction.kind === "split"
                                    ? {
                                        kind: "split",
                                        quantity,
                                        location,
                                        label,
                                        newId: id(),
                                      }
                                    : batchAction.kind === "resolve"
                                      ? {
                                          kind: "resolve",
                                          adjust,
                                          quantity,
                                          unit: i.unit,
                                        }
                                      : {
                                          kind: "consume",
                                          quantity:
                                            kind === "all" ? null : quantity,
                                        },
                                );
                              },
                              (kind || "Updated") + " · " + i.name,
                              "batch:" +
                                i.id +
                                ":" +
                                b.id +
                                ":" +
                                JSON.stringify(batchAction),
                            );
                          }}
                        >
                          {!usable(b, day) && (
                            <>
                              <label>
                                <input type="checkbox" name="discard" />
                                Expired · discard this entire batch
                              </label>
                              <button value="discard">Discard batch</button>
                            </>
                          )}
                          <label>
                            Amount ({i.unit})
                            <input name="amount" type="number" step="any" />
                          </label>
                          {b.quantity === null ? (
                            <>
                              {i.shopping > 0 &&
                                (!i.requestedCode ||
                                  i.requestedCode === b.code) &&
                                convert(1, i.unit, i.shoppingUnit || i.unit) !==
                                  null && (
                                  <label>
                                    <input name="adjust" type="checkbox" />
                                    Reduce list by resolved amount (up to{" "}
                                    {i.shopping} {i.shoppingUnit || i.unit})
                                  </label>
                                )}
                              <button value="resolve">Resolve</button>
                            </>
                          ) : (
                            !b.pending &&
                            usable(b, day) && (
                              <>
                                <button value="consume">Consume</button>
                                {(!b.prepared ||
                                  (i.consume ??
                                    suggestAction(i.category, i.unit)) !==
                                    "whole") && (
                                  <button value="all">Use all</button>
                                )}
                              </>
                            )
                          )}
                          {!b.pending && (
                            <label>
                              <input
                                type="checkbox"
                                name="prepared"
                                defaultChecked={b.prepared}
                              />{" "}
                              One prepared portion
                            </label>
                          )}
                          <label>
                            Label
                            <input name="label" defaultValue={b.label} />
                          </label>
                          <label>
                            Location
                            <input name="place" defaultValue={b.location} />
                          </label>
                          {b.quantity !== null && (
                            <button value="split">
                              Split to label & location
                            </button>
                          )}
                          <label>
                            Expiry
                            <input
                              type="date"
                              name="expiry"
                              defaultValue={b.expires}
                            />
                          </label>
                          <label>
                            Estimated meals for this batch (optional)
                            <input
                              type="number"
                              step="any"
                              name="estimate"
                              defaultValue={b.mealEstimate}
                            />
                          </label>
                          <label>
                            <input
                              name="soup"
                              type="checkbox"
                              defaultChecked={b.tags.includes("soup")}
                            />{" "}
                            Soup
                          </label>
                          <BatchVariant b={b} />
                          <button value="save">Save / move</button>
                        </form>
                      </BatchActions>
                    </section>
                  )}
                />
                <div key={i.unit + String(i.consume)}>
                  {!knownUnit(i.unit) && (
                    <strong>Review legacy unit · {i.unit}</strong>
                  )}
                  <details>
                    <summary>Category · {i.category}</summary>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const category = val(
                          new FormData(e.currentTarget),
                          "category",
                        ) as Item["category"];
                        save(
                          editItem(i.id, "Changed category", (x) => {
                            if (
                              x.category !== i.category ||
                              !categories.includes(category)
                            )
                              throw Error("Check the category again");
                            x.category = category;
                          }),
                          "Category saved",
                        );
                      }}
                    >
                      <label>
                        Item category
                        <select name="category" defaultValue={i.category}>
                          {categories.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                      </label>
                      <small>
                        Choose Frozen Breakfast for frozen morning meals,
                        Breakfast for other breakfast foods. Raw ingredients
                        keep their food category. Changing category changes
                        which goal can count this item.
                      </small>
                      <button>Save category</button>
                    </form>
                  </details>
                  <Setting s={s} i={i} save={save} />
                  <PrepSetting s={s} i={i} save={save} />
                </div>
                <Units {...{ s, save, i }} />
                <SuggestionSettings
                  shared={s.targets?.find((t) => participates(i, t))?.mode}
                  key={JSON.stringify([
                    i.unit,
                    i.policy,
                    i.reserve,
                    i.mealsPerUnit,
                  ])}
                  item={i}
                  save={save}
                />
              </StockEntry>
            </Fragment>
          );
        },
      )}
      <Code s={s} save={save} />
    </>
  );
}
// An unlinked receipt line keeps its own original packaging throughout edits.
type DraftLine = PurchaseLine & { sameAsStock?: boolean };
function blank(): DraftLine {
  return {
    id: id(),
    itemId: id(),
    name: "",
    category: "Other",
    sameAsStock: true,
    currency: "CAD",
    purchased: 1,
    purchaseUnit: "",
    inventoryQuantity: null,
    inventoryUnit: "pcs",
    location: "",
    label: "",
    tags: [],
  };
}
function fresh(): Purchase {
  return {
    id: id(),
    date: today(),
    store: "",
    source: "manual",
    lines: [blank()],
  };
}
export function PurchaseForm({
  initialItem,
  s,
  save,
  scanPhoto,
  privateMode,
  onPrep,
}: Props & {
  initialItem?: string;
  privateMode?: boolean;
  onPrep?: () => void;
  scanPhoto?: (file: File, s: State) => Promise<Purchase>;
}) {
  const [p, setDraft] = useState(() => {
      const draft = fresh();
      const i = s.items.find((x) => x.id === initialItem);
      if (i) {
        const sku = s.products?.find(
          (v) => v.code === i.requestedCode && v.itemId === i.id,
        );
        Object.assign(draft.lines[0], {
          itemId: i.id,
          name: i.name,
          category: i.category,
          inventoryUnit: i.unit,
          code: sku?.code,
          retail: sku?.retail,
          variant: sku?.variant,
        });
      }
      return draft;
    }),
    [error, warn] = useState("");
  const [checks, review] = useState(new Map<string, string>());
  const issues = receiptIssues(s, {
    ...p,
    lines: p.lines.map((l: DraftLine) =>
      p.source === "manual" && l.sameAsStock
        ? {
            ...l,
            purchased: l.inventoryQuantity ?? 0,
            purchaseUnit: l.inventoryUnit,
          }
        : l,
    ),
  });
  const [approval, approve] = useState("");
  const signature = JSON.stringify([p, s.revision, issues.candidates]);
  const external = p.source !== "manual";
  const needs = (l: PurchaseLine) =>
    external || !!l.code || !s.items.some((i) => i.id === l.itemId);
  const confirmed = (l: PurchaseLine) =>
    !needs(l) || checks.get(l.id) === confirmation(l, p.store, external);
  function set(next: Purchase) {
    approve("");
    if (next.id !== p.id) review(new Map());
    setDraft(next);
  }
  function load(draft: Purchase) {
    approve("");
    review(new Map());
    setDraft(draft);
    warn("");
  }
  return (
    <>
      {!privateMode && !scanPhoto && (
        <button onClick={() => set(market)}>Try carrots, loin & Wagyu</button>
      )}
      {scanPhoto ? (
        <label>
          Scan receipt photo
          <input
            type="file"
            accept="image/*"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file)
                try {
                  load(await scanPhoto(file, s));
                  warn("");
                } catch (err) {
                  warn(String(err));
                }
            }}
          />
        </label>
      ) : privateMode ? null : (
        <button
          onClick={() => {
            load({ ...sampleReceipt, original: sampleReceipt });
            warn("");
          }}
        >
          Sample scan · no upload
        </button>
      )}
      <details>
        <summary>Import assistant JSON</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            try {
              const raw = val(new FormData(e.currentTarget), "json");
              const draft = assistant(raw, s);
              load({
                ...draft,
                lines: draft.lines.map(({ ...l }: DraftLine) => {
                  delete l.sameAsStock;
                  return l;
                }),
                original: JSON.parse(raw),
              });
              warn("");
            } catch (err) {
              warn(String(err));
            }
          }}
        >
          <textarea
            aria-label="Assistant JSON"
            name="json"
            defaultValue={
              privateMode
                ? ""
                : JSON.stringify(
                    scanPhoto
                      ? {
                          id: "demo-import",
                          store: "Demo",
                          date: today(),
                          lines: [
                            {
                              name: "Instant noodles",
                              purchased: 1,
                              purchaseUnit: "bag",
                              inventoryQuantity: 4,
                              inventoryUnit: "pack",
                              packsPerBag: 4,
                            },
                          ],
                        }
                      : {
                          ...sampleReceipt,
                          id: "assistant-example",
                          receiptRef: "A-02",
                        },
                    null,
                    2,
                  )
            }
          />
          <button>Review import</button>
        </form>
      </details>
      <p role="alert">{error}</p>
      {external && p.original != null && (
        <details>
          <summary>Source receipt</summary>
          <pre>{JSON.stringify(p.original, null, 2)}</pre>
        </details>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const now =
            (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ===
            "now";
          const outstanding = p.lines.findIndex((l) => !confirmed(l));
          if (outstanding !== -1) {
            const el = (
              e.currentTarget as HTMLFormElement
            ).querySelectorAll<HTMLDetailsElement>(".line")[outstanding];
            el.open = true;
            el.querySelector<HTMLInputElement>(".confirm-line input")?.focus();
            warn(
              "Check item " +
                (outstanding + 1) +
                " before recording this purchase.",
            );
            return;
          }
          const receipt: Purchase = {
            ...p,
            reviewed: undefined,
            lines: p.lines.map(({ sameAsStock, ...line }: DraftLine) =>
              p.source === "manual" && sameAsStock
                ? {
                    ...line,
                    purchased: line.inventoryQuantity ?? 0,
                    purchaseUnit: line.inventoryUnit,
                  }
                : line,
            ),
          };
          if (approval === signature)
            receipt.reviewed = {
              revision: s.revision,
              candidates: issues.candidates,
              draft: receiptKey(receipt),
            };
          if (
            await save(
              (x) => recordPurchase(x, receipt),
              "Purchase recorded",
              "purchase:" + JSON.stringify(receipt),
            )
          ) {
            set(fresh());
            if (now) onPrep?.();
          }
        }}
      >
        <label>
          Store
          <input
            required
            value={p.store}
            onChange={(e) => set({ ...p, store: e.target.value })}
          />
        </label>
        <label>
          Date
          <input
            type="date"
            required
            value={p.date}
            onChange={(e) => set({ ...p, date: e.target.value })}
          />
        </label>
        <label>
          Receipt ID
          <input
            readOnly={external && !!(p.original as Purchase)?.receiptRef}
            value={p.receiptRef || ""}
            onChange={(e) => set({ ...p, receiptRef: e.target.value })}
          />
        </label>
        {p.lines.map((l: DraftLine, j) => {
          const patch = (v: Partial<DraftLine>) =>
            set({
              ...p,
              lines: p.lines.map((line, k) =>
                j === k ? { ...line, ...v } : line,
              ),
            });
          const existing = s.items.find((i) => i.id === l.itemId);
          const options =
            external || !existing || l.code ? candidates(s, p.store, l) : [];
          const pack =
            p.source === "manual" &&
            (unit(l.inventoryUnit) === "pack" ||
              (unit(l.inventoryUnit) === "pcs" &&
                ((!l.sameAsStock && l.purchaseUnit === "bag") ||
                  l.category === "Noodles & Dry Staples" ||
                  s.purchases.some((x) =>
                    x.lines.some((y) => y.itemId === l.itemId && y.packsPerBag),
                  ))));
          const last =
            p.source === "manual" &&
            existing &&
            [...s.purchases]
              .reverse()
              .flatMap((p) => p.lines)
              .find(
                (x) =>
                  x.itemId === existing.id &&
                  x.inventoryUnit === existing.unit &&
                  x.inventoryQuantity !== null &&
                  (!l.code || l.code === x.code) &&
                  (!l.retail || retailKey(l.retail) === retailKey(x.retail)),
              );
          const related = p.lines.filter((row) => row.itemId === l.itemId);
          const bags = pack && !l.sameAsStock && l.purchaseUnit === "bag";
          const chooseSize = (n?: number) =>
            patch({
              sameAsStock: false,
              ...bagCount(bags ? l.purchased : 1, n),
            });
          return (
            <section className="purchase-entry" key={l.id}>
              <details className="line" open>
                <summary>
                  Item {j + 1} · {l.name || "New item"} ·{" "}
                  {l.inventoryQuantity ?? "?"} {l.inventoryUnit}{" "}
                  {l.uncertain || !confirmed(l) ? "· Review" : ""}{" "}
                  {l.totalPrice !== undefined &&
                    "· " +
                      (l.currency || "CAD") +
                      " " +
                      l.totalPrice.toFixed(2)}
                </summary>
                {l.code && (
                  <small>
                    {l.variant || "Confirm product variant"} · {l.code}
                  </small>
                )}
                {external && l.uncertain && (
                  <p>
                    Check the source, match and quantity. Conflicting stock
                    units need a new count. Clear the uncertainty flag in price
                    details after checking.
                  </p>
                )}
                {external && (
                  <small>
                    Receipt · {l.alias || l.name} · {l.purchased}{" "}
                    {l.purchaseUnit} {retailText(l.retail)}
                  </small>
                )}
                {!!options.length && (
                  <div className="matches">
                    <small>Possible matches · check the product</small>
                    {options.map(
                      ({ item: i, product, retail, conflict, reason }, k) => (
                        <button
                          type="button"
                          key={k}
                          onClick={() => {
                            const n =
                              l.inventoryQuantity === null
                                ? null
                                : convert(
                                    l.inventoryQuantity,
                                    l.inventoryUnit,
                                    i.unit,
                                  );
                            patch({
                              itemId: i.id,
                              name: i.name,
                              category: i.category,
                              inventoryUnit: i.unit,
                              inventoryQuantity: n,
                              consume: undefined,
                              code: product?.code,
                              variant: product?.variant,
                              retail,
                              prepared: false,
                              pending: undefined,
                              packsPerBag: ["pcs", "pack"].includes(i.unit)
                                ? l.packsPerBag
                                : undefined,
                            });
                          }}
                        >
                          {i.name} · {i.unit} {product?.variant}{" "}
                          {retailText(retail)}
                          <small>
                            {reason}
                            {conflict &&
                              " · Different " +
                                conflict +
                                " — choose only to replace"}
                          </small>
                        </button>
                      ),
                    )}
                  </div>
                )}
                <div className="row">
                  <label>
                    Match
                    <select
                      value={existing?.id || ""}
                      onChange={(e) => {
                        const i = s.items.find((i) => i.id === e.target.value);
                        patch({
                          ...(p.source === "manual"
                            ? {
                                sameAsStock: true,
                                purchased: 1,
                                purchaseUnit: "",
                                packsPerBag: undefined,
                              }
                            : {}),
                          consume: undefined,
                          retail: undefined,
                          prepared: false,
                          pending: undefined,
                          ...(s.products?.some((x) => x.code === l.code)
                            ? { code: undefined, variant: undefined }
                            : {}),
                          itemId: i?.id || id(),
                          name: i?.name || (external ? l.alias || l.name : ""),
                          category: i?.category || "Other",
                          inventoryUnit: i?.unit || "pcs",
                          inventoryQuantity: null,
                        });
                      }}
                    >
                      <option value="">Create new</option>
                      {s.items.map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {!existing && (
                    <>
                      <label>
                        Name
                        <input
                          required
                          value={l.name}
                          onChange={(e) =>
                            patch({
                              name: e.target.value,
                            })
                          }
                        />
                      </label>
                      <label>
                        Category
                        <select
                          value={l.category}
                          onChange={(e) =>
                            patch({
                              category: e.target.value as Item["category"],
                            })
                          }
                        >
                          {categories.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                      </label>
                    </>
                  )}
                  {!existing && (
                    <label>
                      Inventory unit
                      <UnitSelect
                        stock
                        required

                        value={l.inventoryUnit}
                        onChange={(e) =>
                          patch({
                            consume: undefined,
                            inventoryUnit: e.target.value,
                            ...(bags
                              ? {
                                  sameAsStock: true,
                                  packsPerBag: undefined,
                                  inventoryQuantity: null,
                                }
                              : {}),
                          })
                        }
                      />
                    </label>
                  )}
                  {!existing && l.inventoryUnit === "pcs" && (
                    <small>
                      1 pc = one item, such as a can or individual noodle pack.
                      Enter retail bags separately.
                    </small>
                  )}
                  {!existing && (
                    <Action
                      value={
                        l.consume ??
                        suggestAction(l.category, l.inventoryUnit || "pcs")
                      }
                      u={l.inventoryUnit || "pcs"}
                      onChange={(consume) => patch({ consume })}
                    />
                  )}
                  {last && l.inventoryQuantity === null && (
                    <button
                      type="button"
                      onClick={() =>
                        patch({
                          sameAsStock: false,
                          inventoryUnit: last.inventoryUnit,
                          inventoryQuantity: last.inventoryQuantity,
                          purchased: last.purchased,
                          purchaseUnit: last.purchaseUnit,
                          packsPerBag: last.packsPerBag,
                          code: last.code,
                          variant: last.variant,
                          retail: last.retail,
                        })
                      }
                    >
                      Repeat quantity · {last.purchased} {last.purchaseUnit} →{" "}
                      {last.inventoryQuantity} {last.inventoryUnit}{" "}
                      {last.variant} {retailText(last.retail)}
                    </button>
                  )}
                  {pack && (
                    <div style={{ width: "100%" }}>
                      <small>Buying multipacks? Choose a bag size.</small>
                      {bagSizes(s, l.itemId, l.code).map((n) => (
                        <button
                          key={n}
                          type="button"
                          aria-pressed={bags && l.packsPerBag === n}
                          onClick={() => chooseSize(n)}
                        >
                          {n}-pack
                        </button>
                      ))}
                      {!bags && (
                        <button type="button" onClick={() => chooseSize()}>
                          Other size
                        </button>
                      )}
                      {bags && (
                        <>
                          <div className="row">
                            <label>
                              Bags purchased
                              <input
                                type="number"
                                min="1"
                                step="1"
                                required
                                value={l.purchased || ""}
                                onChange={(e) =>
                                  patch(
                                    bagCount(+e.target.value, l.packsPerBag),
                                  )
                                }
                              />
                            </label>
                            <label>
                              {l.inventoryUnit === "pcs"
                                ? "Pieces per bag"
                                : "Packs per bag"}
                              <input
                                type="number"
                                min="1"
                                step="1"
                                placeholder="Unknown"
                                value={l.packsPerBag ?? ""}
                                onChange={(e) =>
                                  chooseSize(
                                    e.target.value
                                      ? +e.target.value
                                      : undefined,
                                  )
                                }
                              />
                            </label>
                          </div>
                          <p aria-live="polite">
                            {l.packsPerBag
                              ? l.purchased +
                                " × " +
                                l.packsPerBag +
                                " = " +
                                l.inventoryQuantity +
                                (l.inventoryUnit === "pcs"
                                  ? " pcs"
                                  : " individual packs")
                              : "Enter the actual total below or leave it unknown."}
                          </p>
                          {l.packsPerBag !== undefined && (
                            <button type="button" onClick={() => chooseSize()}>
                              Enter actual total
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              patch({
                                sameAsStock: true,
                                packsPerBag: undefined,
                                purchaseUnit: "",
                                purchased: 1,
                                inventoryQuantity: null,
                              })
                            }
                          >
                            {l.inventoryUnit === "pcs"
                              ? "Individual pieces"
                              : "Individual packs"}
                          </button>
                          {related.length > 1 && related.at(-1) === l && (
                            <p aria-live="polite">
                              {l.name} ·{" "}
                              {related.reduce(
                                (n, row) => n + (row.inventoryQuantity ?? 0),
                                0,
                              )}{" "}
                              {l.inventoryUnit === "pcs"
                                ? "pcs total"
                                : "packs total"}
                              {related.some(
                                (row) => row.inventoryQuantity === null,
                              ) && " + unknown"}
                            </p>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const next: DraftLine = {
                                ...blank(),
                                name: l.name,
                                category: l.category,
                                itemId: l.itemId,
                                inventoryUnit: l.inventoryUnit,
                                sameAsStock: false,
                                ...bagCount(1),
                              };
                              set({ ...p, lines: [...p.lines, next] });
                            }}
                          >
                            + Another bag size
                          </button>
                        </>
                      )}
                    </div>
                  )}
                  {(!bags || l.packsPerBag === undefined) && (
                    <>
                      {" "}
                      {existing &&
                        [...groups.Mass, ...groups.Volume].includes(
                          existing.unit,
                        ) && (
                          <label>
                            Entry unit
                            <select
                              value={l.inventoryUnit}
                              onChange={(e) =>
                                patch({
                                  inventoryUnit: e.target.value,
                                  inventoryQuantity:
                                    l.inventoryQuantity === null
                                      ? null
                                      : convert(
                                          l.inventoryQuantity,
                                          l.inventoryUnit,
                                          e.target.value,
                                        ),
                                })
                              }
                            >
                              {[...groups.Mass, ...groups.Volume]
                                .filter(
                                  (u) => convert(1, u, existing.unit) !== null,
                                )
                                .map((u) => (
                                  <option key={u}>{u}</option>
                                ))}
                            </select>
                          </label>
                        )}
                      <label>
                        Stock quantity{" "}
                        {l.inventoryUnit && "(" + l.inventoryUnit + ")"}
                        <input
                          type="number"
                          step="any"
                          required={!!l.sameAsStock}
                          placeholder={l.sameAsStock ? "Amount" : "Unknown"}
                          value={l.inventoryQuantity ?? ""}
                          onChange={(e) =>
                            patch({
                              inventoryQuantity: e.target.value
                                ? +e.target.value
                                : null,
                            })
                          }
                        />
                      </label>
                    </>
                  )}
                  <label>
                    Total price
                    <input
                      type="number"
                      step="any"
                      value={l.totalPrice ?? ""}
                      onChange={(e) =>
                        patch({
                          totalPrice: e.target.value
                            ? +e.target.value
                            : undefined,
                        })
                      }
                    />
                  </label>
                </div>
                {l.inventoryUnit === "portion" && (
                  <small>Count one portion per prep bag.</small>
                )}
                {p.source === "manual" && !bags && (
                  <label>
                    <input
                      type="checkbox"
                      checked={!l.sameAsStock}
                      onChange={(e) =>
                        patch({
                          sameAsStock: !e.target.checked,
                          ...(pack && e.target.checked
                            ? { purchaseUnit: "bag" }
                            : {}),
                        })
                      }
                    />{" "}
                    Different receipt packaging or unknown stock
                  </label>
                )}
                {!l.sameAsStock && !bags && (
                  <details open={p.source === "manual"}>
                    <summary>
                      Receipt details · {l.purchased} {l.purchaseUnit}
                    </summary>
                    <div className="row">
                      {" "}
                      <label>
                        Purchased
                        <input
                          type="number"
                          step="any"
                          required
                          value={l.purchased || ""}
                          onChange={(e) =>
                            patch({ purchased: +e.target.value })
                          }
                        />
                      </label>
                      <label>
                        Purchase unit
                        <UnitSelect
                          required

                          value={l.purchaseUnit}
                          onChange={(e) =>
                            patch({ purchaseUnit: e.target.value })
                          }
                        />
                      </label>
                    </div>
                  </details>
                )}

                <Code {...{ s, save, patch, line: l, store: p.store }} />
                <VariantInput s={s} l={l} patch={patch} />
                {comparison(l) && (
                  <small>Effective cost · {comparison(l)}</small>
                )}
                {existing && <Prices s={s} item={existing} line={l} />}
                <Pricing l={l} patch={patch} />
                <PrepChoice
                  key={l.itemId + ":" + l.category}
                  purchase
                  s={s}
                  save={save}
                  source={
                    existing ?? {
                      id: l.itemId,
                      name: l.name,
                      category: l.category,
                      unit: l.inventoryUnit,
                    }
                  }
                  value={l.pending}
                  choose={(pending) => patch({ pending, prepared: false })}
                />
                {!l.pending &&
                  (l.consume ??
                    existing?.consume ??
                    suggestAction(l.category, l.inventoryUnit)) === "whole" && (
                    <label>
                      <input
                        type="checkbox"
                        checked={!!l.prepared}
                        onChange={(e) => patch({ prepared: e.target.checked })}
                      />{" "}
                      Already one prepared portion
                    </label>
                  )}
                <details>
                  <summary>Location, label & expiry</summary>
                  <label>
                    Location
                    <input
                      value={l.location}
                      onChange={(e) => patch({ location: e.target.value })}
                    />
                  </label>
                  <label>
                    Label
                    <input
                      value={l.label}
                      onChange={(e) => patch({ label: e.target.value })}
                    />
                  </label>
                  <label>
                    Expiry
                    <input
                      type="date"
                      value={l.expires || ""}
                      onChange={(e) => patch({ expires: e.target.value })}
                    />
                  </label>
                </details>

                {needs(l) && (
                  <label className="confirm-line">
                    <input
                      type="checkbox"
                      checked={confirmed(l)}
                      disabled={
                        !l.name.trim() || !l.inventoryUnit || !!l.uncertain
                      }
                      onChange={(e) => {
                        const next = new Map(checks);
                        if (e.target.checked)
                          next.set(l.id, confirmation(l, p.store, external));
                        else next.delete(l.id);
                        review(next);
                        warn("");
                      }}
                    />
                    {existing ? "Confirm match" : "Create new"} ·{" "}
                    {l.name || "Enter a name"} ·{" "}
                    {l.inventoryQuantity ?? "unknown"} {l.inventoryUnit}{" "}
                    {l.variant} {retailText(l.retail)}{" "}
                    {l.alias && l.code && " · Store alias: " + l.alias}
                  </label>
                )}
                {p.lines.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      set({ ...p, lines: p.lines.filter((x) => x !== l) })
                    }
                  >
                    Remove line
                  </button>
                )}
              </details>
            </section>
          );
        })}
        <button
          type="button"
          onClick={() => set({ ...p, lines: [...p.lines, blank()] })}
        >
          + Line
        </button>
        {p.lines.some((l) => l.pending) && (
          <button value="now">Save & process now</button>
        )}
        {issues.candidates.length > 0 && (
          <label>
            <input
              type="checkbox"
              checked={approval === signature}
              onChange={(e) => approve(e.target.checked ? signature : "")}
            />
            {issues.rows.length > 0 &&
              "Separate receipt from " +
                issues.rows
                  .map(
                    (x) =>
                      x.store + " " + x.date + " " + (x.receiptRef || x.id),
                  )
                  .join(", ") +
                ". "}
            {issues.mismatch &&
              "Incomplete or conflicting totals. I checked the line prices and want to use them."}
          </label>
        )}
        <small>
          Unsaved draft · {p.source === "demo" ? "Sample scan" : p.source}
        </small>
        <button className="primary">Confirm purchase</button>
        <button type="button" onClick={() => set(fresh())}>
          Clear
        </button>
      </form>
    </>
  );
}
