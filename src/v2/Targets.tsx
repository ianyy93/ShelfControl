import { readiness } from "./domain";
import { useState } from "react";
import {
  categories,
  mealOnly,
  participates,
  sharedCoverage,
  targetEdit,
  convert,
  type State,
  type Target,
  type Category,
  type Edit,
  type Item,
} from "./domain";
import { UnitSelect } from "./Controls";
type Props = { s: State; save: (edit: Edit, msg?: string) => Promise<boolean> };
const fmt = (n: number) => +n.toFixed(3);
const label = (t: Target) =>
  t.mode === "off"
    ? "Off"
    : t.quantity + " " + (t.mode === "meals" ? "household meals" : t.unit);
export function Targets({ s, save }: Props) {
  const [cat, choose] = useState<Category>("Vegetables");
  const saved = s.targets?.find((t) => t.category === cat);
  return (
    <details className="targets">
      <summary>
        Category targets ·{" "}
        {s.targets?.filter((t) => t.mode !== "off").length || 0} active
      </summary>
      <small>
        Optional. Share one goal across interchangeable items. Categories you
        haven’t set keep their original settings.
      </small>
      <label>
        Plan category
        <select
          value={cat}
          onChange={(e) => choose(e.target.value as Category)}
        >
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <Editor
        key={cat + JSON.stringify(saved)}
        {...{ s, save, category: cat, saved }}
      />
    </details>
  );
}
function Editor({
  s,
  save,
  category,
  saved,
}: Props & { key?: string; category: Category; saved?: Target }) {
  const items = s.items.filter((i) => i.category === category);
  const [mode, setMode] = useState<Target["mode"]>(
    saved?.mode ?? (mealOnly(category) ? "meals" : "stock"),
  );
  const [unit, setUnit] = useState(saved?.unit || "");
  const [quantity, setQuantity] = useState(saved ? String(saved.quantity) : "");
  const [rate, setRate] = useState(saved?.rate ? String(saved.rate) : "");
  const [except, setExcept] = useState<string[]>(
    saved?.except.filter((k) => items.some((i) => i.id === k)) ?? [],
  );
  const target: Target = {
    mode,
    category,
    quantity: mode === "off" ? 0 : +quantity,
    except,
    ...(mode === "stock"
      ? { unit }
      : mode === "meals" && rate
        ? { unit, rate: +rate }
        : {}),
  };
  const active = target.quantity > 0 && mode !== "off";
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        await save((x) => {
          if (
            JSON.stringify(x.targets?.find((t) => t.category === category)) !==
            JSON.stringify(saved)
          )
            throw Error("Target changed. Check again.");
          return targetEdit(
            active
              ? target
              : { mode: "off", category, quantity: 0, except: [] },
          )(x);
        }, "Category target saved");
      }}
    >
      <small>Current · {saved ? label(saved) : "Original item settings"}</small>
      <label>
        Target type
        <select
          value={mode}
          onChange={(e) => {
            setMode(e.target.value as Target["mode"]);
            setQuantity("");
            setRate("");
            setUnit("");
          }}
        >
          <option value="off">Off</option>
          <option value="meals">Household meals</option>
          {!mealOnly(category) && <option value="stock">Minimum stock</option>}
        </select>
      </label>
      {mode !== "off" && (
        <>
          <label>
            Shared target
            <input
              type="number"
              min="0"
              max="100000000"
              step="any"
              required
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </label>
          {mode === "meals" && (
            <label>
              Meals per unit · optional
              <input
                type="number"
                min="0.000001"
                step="any"
                value={rate}
                placeholder="Use item or batch estimates only"
                onChange={(e) => setRate(e.target.value)}
              />
            </label>
          )}
          {(mode === "stock" || rate) && (
            <label>
              Target unit
              <UnitSelect
                stock
                legacy
                required={active}
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
              />
            </label>
          )}
          <small>
            0 turns off this category goal. A shared goal replaces separate
            minimums for included items, including future compatible items.
            Batch and item estimates take priority.
          </small>
          {active && (mode !== "stock" || unit) && (
            <details>
              <summary>
                Included items &amp; exceptions ·{" "}
                {items.filter((i) => participates(i, target)).length} of{" "}
                {items.length}
              </summary>
              <small>
                Uncheck an item to keep its own minimum or buy it as needed.
                Different units stay separate.
              </small>
              {items.map((i) => {
                const compatible =
                  mode === "meals" || convert(1, i.unit, unit) !== null;
                return (
                  <label key={i.id}>
                    <input
                      type="checkbox"
                      checked={participates(i, target)}
                      disabled={!compatible}
                      onChange={() =>
                        setExcept(
                          except.includes(i.id)
                            ? except.filter((x) => x !== i.id)
                            : [...except, i.id],
                        )
                      }
                    />
                    {i.name} · {i.unit}
                    {!compatible
                      ? " · incompatible"
                      : i.reserve
                        ? " · own minimum " + i.reserve
                        : ""}
                  </label>
                );
              })}
            </details>
          )}
        </>
      )}
      {!active && (
        <small>
          Off stops category meal and stock prompts. Individual minimums still
          apply.
        </small>
      )}
      <button>Save category target</button>
    </form>
  );
}
export function SharedGoal({
  goal,
  add,
}: {
  key?: string;
  goal: ReturnType<typeof sharedCoverage>;
  add: (i: Item, n: number) => void;
}) {
  const { target: t, amount, unknown, expiring, pending, gap, members } = goal;
  const u =
    t.mode === "meals"
      ? "meals"
      : t.quantity !== 1 && ["can", "pack", "portion"].includes(t.unit!)
        ? t.unit + "s"
        : t.unit;
  return (
    <details className="goal">
      <summary>
        {t.category}
        <small>
          {fmt(amount)} of {t.quantity} {u} ·{" "}
          {gap > 1e-8 ? fmt(gap) + " short" : "Target met"}
          {unknown || pending ? " · Check stock" : ""}
        </small>
      </summary>
      <small>
        For the next shop. Soup, expired stock and pending prep aren’t counted.{" "}
        {expiring > 0 && expiring + " batches won’t last until the shop."}{" "}
        {unknown > 0 &&
          unknown + " batches missing a quantity or meal estimate."}{" "}
        {pending && "Check pending preparation before buying."}
      </small>
      {members.length === 0 && <p>No compatible items yet.</p>}
      {members.map((i) => (
        <div key={i.id} className="stock-peek">
          <span>
            {i.name} <small>{readiness(i)}</small>{" "}
            {i.shopping > 0 && " · " + i.shopping + " on list"}
          </span>
          <button onClick={() => add(i, 1)}>+ 1 {i.unit}</button>
        </div>
      ))}
    </details>
  );
}
