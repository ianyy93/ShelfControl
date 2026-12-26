import type { ComponentProps } from "react";
import { groups, knownUnit, unit } from "./domain";
export function UnitSelect({
  stock = false,
  legacy = false,
  ...props
}: ComponentProps<"select"> & { stock?: boolean; legacy?: boolean }) {
  const raw = String(props.value ?? "");
  const simple = ["pcs", "portion", ...groups.Mass, ...groups.Volume];
  const options = stock
    ? {
        Stock: simple,
        "Other · existing labels": [
          ...groups.Count,
          ...groups.Packaging,
        ].filter((x) => !simple.includes(x) && (legacy || x === unit(raw))),
      }
    : groups;
  return (
    <select {...props} value={raw ? unit(raw) : props.value}>
      <option value="">Choose unit</option>
      {raw && !knownUnit(raw) && (
        <option disabled value={unit(raw)}>
          Review · {raw}
        </option>
      )}
      {Object.entries(options).map(([name, units]) => (
        <optgroup key={name} label={name}>
          {units.map((u) => (
            <option key={u} value={u}>
              {u === "ml"
                ? "mL"
                : u === "l"
                  ? "L"
                  : u === "oz"
                    ? "oz (mass)"
                    : u}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
export function ask(message: string, action = "Confirm") {
  return new Promise<boolean>((resolve) => {
    const dialog = document.createElement("dialog"),
      title = document.createElement("h2"),
      cancel = document.createElement("button"),
      ok = document.createElement("button");
    title.id = "decision";
    title.textContent = message;
    dialog.setAttribute("aria-labelledby", title.id);
    cancel.textContent = "Cancel";
    ok.textContent = action;
    cancel.onclick = () => dialog.close();
    ok.onclick = () => dialog.close("yes");
    dialog.onclose = () => {
      dialog.remove();
      resolve(dialog.returnValue === "yes");
    };
    dialog.append(title, cancel, ok);
    document.body.append(dialog);
    dialog.showModal();
    cancel.focus();
  });
}
