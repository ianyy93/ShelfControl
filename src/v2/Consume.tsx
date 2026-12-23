import { UnitSelect } from "./Controls";
import { useState } from "react";
import {
  editItem,
  suggestAction,
  unit,
  type Consume,
  type Item,
  type Edit,
  type Category,
} from "./domain";

export function Action({
  value,
  u,
  onChange,
}: {
  value: Consume;
  u: string;
  onChange: (a: Consume) => void;
}) {
  return (
    <div className="action">
      <label>
        Default consume
        <select
          value={typeof value === "number" ? "fixed" : value}
          onChange={(e) =>
            onChange(
              e.target.value === "fixed" ? 1 : (e.target.value as Consume),
            )
          }
        >
          <option value="whole">Whole selected prepared pack</option>
          <option value="fixed">Fixed amount</option>
          <option value="manual">Enter each time</option>
        </select>
      </label>
      {typeof value === "number" && (
        <label>
          Default amount ({u})
          <input
            type="number"
            min="0.000001"
            step="any"
            required
            value={value || ""}
            onChange={(e) => onChange(+e.target.value)}
          />
        </label>
      )}
    </div>
  );
}
export function Setting({
  i,
  save,
}: {
  i: Item;
  save: (edit: Edit) => Promise<boolean>;
}) {
  const current = i.consume ?? suggestAction(i.category, i.unit);
  const [value, set] = useState(current);
  return (
    <details>
      <summary>
        Default consume ·{" "}
        {typeof current === "number"
          ? current + " " + i.unit
          : current === "whole"
            ? "whole prepared pack"
            : "manual"}
      </summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(
            editItem(i.id, "Changed default consume", (x) => {
              if (x.unit !== i.unit) throw Error("Unit changed");
              x.consume = value;
            }),
          );
        }}
      >
        <Action value={value} u={i.unit} onChange={set} />
        <button>Save default</button>
      </form>
    </details>
  );
}
export function ListUnit({ category }: { category: Category }) {
  const [u, set] = useState("pcs"),
    [action, choose] = useState<Consume>();
  return (
    <>
      <label>
        Inventory unit
        <UnitSelect
          name="unit"

          required
          value={u}
          onChange={(e) => {
            set(e.target.value);
            choose(undefined);
          }}
        />
      </label>
      <Action
        value={action ?? suggestAction(category, u)}
        u={unit(u)}
        onChange={choose}
      />
      <input
        type="hidden"
        name="action"
        value={action ?? suggestAction(category, u)}
      />
    </>
  );
}
