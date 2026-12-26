import { UnitSelect } from "./Controls";
import { useState } from "react";
import {
  editItem,
  suggestAction,
  unit,
  type Consume,
  type State,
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
          <option value="whole">Whole selected portion</option>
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
export function learnedUse(s: State, i: Item): Consume | undefined {
  const uses = (s.events ?? [])
    .filter(
      (e) =>
        e.itemId === i.id && (e.op as { kind?: string })?.kind === "consume",
    )
    .slice(-3);
  const votes = new Map<Consume, number>();
  for (const e of uses) {
    if (e.stockUnit !== i.unit) continue;
    const before = e.before as { quantity: number; prepared?: boolean };
    const n = (e.op as { quantity: number | null }).quantity ?? before.quantity;
    const choice = before.prepared && n === before.quantity ? "whole" : n;
    if (!choice) continue;
    votes.set(choice, (votes.get(choice) ?? 0) + 1);
  }
  return [...votes].find(([, n]) => n >= 2)?.[0];
}
export function Setting({
  s,
  i,
  save,
}: {
  s: State;
  i: Item;
  save: (edit: Edit) => Promise<boolean>;
}) {
  const tip = learnedUse(s, i);
  const current = i.consume ?? suggestAction(i.category, i.unit);
  const [value, set] = useState(current);
  return (
    <details>
      <summary>
        Default consume ·{" "}
        {typeof current === "number"
          ? current + " " + i.unit
          : current === "whole"
            ? "whole prepared portion"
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
        {tip !== undefined && tip !== current && (
          <button type="button" onClick={() => set(tip)}>
            Try usual · {tip === "whole" ? "whole portion" : tip + " " + i.unit}
          </button>
        )}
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
          stock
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
