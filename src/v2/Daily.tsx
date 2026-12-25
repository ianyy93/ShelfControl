import { readiness } from "./domain";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ask } from "./Controls";
import {
  consumeSelected,
  editItem,
  ordered,
  shortcut,
  knownUnit,
  batchRetail,
  type Batch,
  type Item,
  type Edit,
} from "./domain";
import { retailText } from "./Variants";
type Props = {
  i: Item;
  shown: Batch[];
  purchase: (id: string) => void;
  save: (edit: Edit, msg?: string, key?: string) => Promise<boolean>;
};
export function Daily(props: Props) {
  const [open, toggle] = useState(false);
  return (
    <>
      <button
        className="actions"
        aria-label={"Actions · " + props.i.name}
        aria-haspopup="dialog"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          toggle(true);
        }}
      >
        Actions
      </button>
      {open &&
        createPortal(
          <Menu {...props} close={() => toggle(false)} />,
          document.body,
        )}
    </>
  );
}
function Menu({
  i,
  shown,
  purchase,
  save,
  close,
}: Props & { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const choices = ordered({ ...i, batches: shown }).filter(
    (b) => shortcut(i, b) && !b.tags.includes("soup"),
  );
  const [n, set] = useState("1");
  return (
    <dialog
      ref={ref}
      onClose={close}
      className="prices daily"
      aria-label="Item actions"
    >
      <div className="price-heading">
        <b>{i.name}</b>
        <button onClick={close}>Close</button>
      </div>
      <small>{readiness({ ...i, batches: shown })}</small>
      {choices.length > 0 ? (
        <small>Choose a batch to use · earliest expiry first</small>
      ) : (
        <small>
          Expand the item to check quantities or use a custom amount.
        </small>
      )}
      {choices.map((b, k) => {
        const action = shortcut(i, b)!;
        const info = [
          retailText(batchRetail(b)),
          b.code,
          b.label,
          b.location,
          b.expires ? "Expiry " + b.expires : "Expiry unknown",
          b.quantity + " " + i.unit + " left",
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <button
            key={b.id}
            onClick={async () => {
              if (
                await ask(
                  action.text + " from batch " + (k + 1) + " · " + info + "?",
                  "Confirm use",
                )
              ) {
                if (
                  await save(
                    consumeSelected(i, b),
                    "Used " + action.quantity + " " + i.unit,
                    "consume:" + i.id + ":" + b.id + ":" + action.quantity,
                  )
                )
                  close();
              }
            }}
          >
            {action.text}
            <small>
              #{k + 1} · {info}
            </small>
          </button>
        );
      })}
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await save(
              editItem(i.id, "Listed", (x) => {
                if (
                  x.unit !== i.unit ||
                  !knownUnit(i.unit) ||
                  (x.shopping && x.shoppingUnit && x.shoppingUnit !== x.unit) ||
                  !(+n > 0)
                )
                  throw Error("Check list unit and quantity");
                x.shoppingUnit = x.unit;
                x.shopping += +n;
              }),
              "Added to list",
            )
          )
            close();
        }}
      >
        <label>
          List amount ({i.unit})
          <input
            value={n}
            required
            type="number"
            min="0.000001"
            step="any"
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <button>Add to list</button>
      </form>
      <button
        className="primary"
        onClick={() => {
          close();
          purchase(i.id);
        }}
      >
        Record purchase
      </button>
    </dialog>
  );
}
