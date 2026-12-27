import { useRef, useState, useEffect } from "react";
import type { Firestore } from "firebase/firestore";
import { request, isAuthError } from "./repository";
import { ask } from "./Controls";

type Intent = { action: "create"; key: string; name: string };
function restore(slot: string): Intent | undefined {
  try {
    const v = JSON.parse(sessionStorage.getItem(slot) || "null");
    if (
      v?.action === "create" &&
      typeof v.name === "string" &&
      typeof v.key === "string"
    )
      return { action: "create", name: v.name, key: v.key };
  } catch {
    /* Tab storage may be disabled. */
  }
}
export function CreateHousehold({
  db,
  uid,
  lists,
  created,
  denied,
}: {
  key?: string;
  db: Firestore;
  uid: string;
  lists: { id: string; name: string }[];
  created: (id: string, name: string) => void;
  denied: () => void;
}) {
  const slot = "sc-pending-create:" + uid;
  const [pending, remember] = useState(() => restore(slot)),
    [name, type] = useState(pending?.name ?? ""),
    [busy, setBusy] = useState(false),
    [message, say] = useState("");
  const lock = useRef(false),
    active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  function store(intent?: Intent) {
    remember(intent);
    try {
      if (intent) sessionStorage.setItem(slot, JSON.stringify(intent));
      else sessionStorage.removeItem(slot);
    } catch {
      /* Keep the in-memory retry. */
    }
  }
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const clean = name.trim();
        if (lock.current || !clean) return;
        lock.current = true;
        setBusy(true);
        try {
          if (
            !pending &&
            lists.some(
              (l) => l.name.trim().toLowerCase() === clean.toLowerCase(),
            )
          ) {
            if (
              !(await ask(
                "You already have a household named " +
                  clean +
                  ". Create a separate empty household with that name?",
                "Create another household",
              )) ||
              !active.current
            )
              return;
          }
          const intent = pending ?? {
            action: "create" as const,
            key: crypto.randomUUID(),
            name: clean,
          };
          store(intent);
          say("");
          const result = await request(db, "", intent);
          if (!active.current) return;
          if (
            typeof result.house !== "string" ||
            !/^h_[a-f0-9]{64}$/.test(result.house)
          )
            throw Error();
          store();
          type("");
          created(result.house, intent.name);
          say(
            "Created " +
              intent.name +
              " · " +
              result.house.slice(-8) +
              ". Selected automatically.",
          );
        } catch (err) {
          if (!active.current) return;
          if (isAuthError(err)) {
            denied();
            return;
          }
          say(
            "Creation not confirmed. Retry this same request to check the result.",
          );
        } finally {
          lock.current = false;
          if (active.current) setBusy(false);
        }
      }}
    >
      <label>
        New household name
        <input
          name="newName"
          required
          maxLength={80}
          readOnly={busy || !!pending}
          value={name}
          onChange={(e) => {
            type(e.target.value);
            say("");
          }}
        />
      </label>
      <button disabled={busy || !name.trim()}>
        {busy
          ? "Creating household…"
          : pending
            ? "Retry same creation"
            : "Create household"}
      </button>
      <p role="status">
        {busy
          ? "Creating " + name + "…"
          : message ||
            (pending ? "Previous creation unconfirmed. Retry safely." : "")}
      </p>
    </form>
  );
}
