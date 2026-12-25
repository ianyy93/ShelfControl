import { useState } from "react";
import { UnitSelect } from "./Controls";
import {
  categories,
  defaultPolicy,
  editItem,
  id,
  normal,
  suggestAction,
  today,
  type Edit,
  type Item,
  type State,
} from "./domain";

type Source = Pick<Item, "id" | "name" | "unit" | "category">;
export function suggestion(s: State, source: Source) {
  const preference = s.items.find((i) => i.id === source.id)?.prep;
  if (preference !== undefined) return s.items.find((i) => i.id === preference);
  for (const e of [...(s.events ?? [])].reverse()) {
    if (e.source === source.id && Array.isArray(e.made) && e.made.length)
      return s.items.find((i) => i.id === e.target);
  }
}
export function PrepSetting({
  s,
  i,
  save,
}: {
  s: State;
  i: Item;
  save: (edit: Edit, msg?: string) => Promise<boolean>;
}) {
  const [value, set] = useState(i.prep);
  const selected = s.items.find((x) => x.id === i.prep);
  return (
    <details>
      <summary>
        Prep shortcut ·{" "}
        {i.prep === null
          ? "No prep"
          : i.prep === i.id
            ? "Repack"
            : selected?.name || "Learn from processing"}
      </summary>
      <small>
        Only a suggestion. Yield and pack sizes are always confirmed separately.
      </small>
      <button type="button" onClick={() => set(undefined)}>
        Learn from processing
      </button>
      <button type="button" onClick={() => set(null)}>
        No prep
      </button>
      <PrepChoice
        s={s}
        save={save}
        source={i}
        value={value ?? undefined}
        choose={set}
      />
      <button
        onClick={() =>
          save(
            editItem(i.id, "Updated prep shortcut", (x) => {
              x.prep = value;
            }),
            "Prep shortcut saved",
          )
        }
      >
        Save shortcut ·{" "}
        {value === undefined
          ? "Learn"
          : value === null
            ? "No prep"
            : s.items.find((x) => x.id === value)?.name}
      </button>
    </details>
  );
}
export function PrepChoice({
  s,
  source,
  value,
  choose,
  save,
  purchase = false,
}: {
  key?: string;
  s: State;
  source: Source;
  value?: string;
  choose: (id?: string) => void;
  save: (edit: Edit, msg?: string) => Promise<boolean>;
  purchase?: boolean;
}) {
  const [search, show] = useState(false),
    [query, type] = useState(""),
    [unit, setUnit] = useState(""),
    [category, setCategory] = useState(source.category);
  const suggested = suggestion(s, source);
  const skip = s.items.find((i) => i.id === source.id)?.prep === null;
  const selected =
    value === source.id ? source : s.items.find((i) => i.id === value);
  const finish = (target?: string) => {
    choose(target);
    show(false);
    type("");
    setUnit("");
  };
  const name = query.trim();
  const add = async () => {
    const target = id();
    if (
      await save((x) => {
        if (
          !unit ||
          !name ||
          normal(name) === normal(source.name) ||
          x.items.some((i) => normal(i.name) === normal(name))
        )
          throw Error("Choose a unique output name and unit");
        const item: Item = {
          id: target,
          name,
          category,
          unit,
          consume: suggestAction(category, unit),
          policy: defaultPolicy(category),
          reserve: 0,
          shopping: 0,
          batches: [],
        };
        return {
          ...x,
          items: [...x.items, item],
          revision: x.revision + 1,
          history: [
            ...x.history,
            { date: today(), id: id(), description: "Added " + name },
          ],
        };
      }, "Output item created")
    )
      finish(target);
  };
  const controls = (
    <div className="prep">
      {selected && (
        <strong>
          {purchase ? "Prepare" : "Output"} · {selected.name} ({selected.unit})
        </strong>
      )}
      {suggested && suggested.id !== source.id && value !== suggested.id && (
        <button type="button" onClick={() => finish(suggested.id)}>
          Make {suggested.name}
        </button>
      )}
      {value !== source.id && (
        <button type="button" onClick={() => finish(source.id)}>
          {source.unit === "portion" ? "Pack portions" : "Repack this item"}
        </button>
      )}
      {purchase && value && (
        <button type="button" onClick={() => finish()}>
          Skip prep
        </button>
      )}
      <button
        type="button"
        aria-expanded={search}
        onClick={() => show(!search)}
      >
        {search ? "Close search" : "Other output…"}
      </button>
      {search && (
        <div
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              (e.target as HTMLElement).tagName === "INPUT"
            )
              e.preventDefault();
          }}
        >
          <label>
            Find or add output
            <input
              type="search"
              value={query}
              onChange={(e) => type(e.target.value)}
            />
          </label>
          {name &&
            s.items
              .filter(
                (i) =>
                  i.id !== source.id && normal(i.name).includes(normal(name)),
              )
              .slice(0, 6)
              .map((i) => (
                <button key={i.id} type="button" onClick={() => finish(i.id)}>
                  {i.name} · {i.unit}
                </button>
              ))}
          {name &&
            normal(name) !== normal(source.name) &&
            !s.items.some((i) => normal(i.name) === normal(name)) && (
              <details>
                <summary>Add “{name}” as a new item</summary>
                <label>
                  Output category
                  <select
                    value={category}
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
                  Output unit
                  <UnitSelect
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                  />
                </label>
                <small>
                  Creates an empty inventory item now. Enter actual yield during
                  processing.
                </small>
                <button type="button" disabled={!unit} onClick={add}>
                  Create & select
                </button>
              </details>
            )}
        </div>
      )}
    </div>
  );
  return purchase &&
    !value &&
    (skip || (!suggested && source.category !== "Meat & Seafood")) ? (
    <details>
      <summary>Optional prep</summary>
      {controls}
    </details>
  ) : (
    controls
  );
}
