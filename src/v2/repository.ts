import { doc, onSnapshot, type Firestore } from "firebase/firestore";
import { getAuth } from "firebase/auth";
import type { Edit, State } from "./domain";
export type Repository = {
  label: string;
  subscribe: (ok: (s: State) => void, fail: (e: Error) => void) => () => void;
  commit: (key: string, edit: Edit) => Promise<State>;
};
export async function request(
  db: Firestore,
  list: string,
  body: unknown,
  base = "",
) {
  const user = getAuth(db.app).currentUser;
  if (!user) throw Error("Please sign in");
  const r = await fetch(base + "/api/household", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + (await user.getIdToken()),
      "X-Household": list,
    },
    body: JSON.stringify(body),
  });
  if (!r.ok)
    throw Object.assign(
      Error(
        r.status === 403
          ? "Access denied"
          : r.status === 409
            ? "Stock changed. Review again."
            : [429, 503].includes(r.status)
              ? "Service limit reached. Check History before retrying later."
              : "Check the entry or connection.",
      ),
      { status: r.status },
    );
  return r.json();
}
function command(s: State, next: State) {
  if (next.purchases.length > s.purchases.length)
    return { kind: "purchase", receipt: next.purchases.at(-1) };
  if ((next.events?.length || 0) > (s.events?.length || 0)) {
    const e: any = next.events!.at(-1);
    if (e.op)
      return { kind: "batch", item: e.itemId, batch: e.batchId, op: e.op };
    return {
      kind: "process",
      source: e.source,
      batch: e.before.id,
      target: e.target,
      used: e.used,
      waste: e.waste,
      outputs: e.made.map(({ quantity, location, label, expires }: any) => ({
        quantity,
        location,
        label,
        expires,
      })),
    };
  }
  const item = next.items.find(
    (x, j) => JSON.stringify(x) !== JSON.stringify(s.items[j]),
  );
  if (!item)
    return {
      kind: "plan",
      plannedMeals: next.plannedMeals,
      plannedSoups: next.plannedSoups,
      nextShop: next.nextShop,
    };
  const previous = s.items.find((i) => i.id === item.id);
  const b = item.batches.find(
    (x, j) => JSON.stringify(x) !== JSON.stringify(previous?.batches[j]),
  );
  if (b) {
    const { label, location, expires, tags, prepared, mealEstimate } = b;
    return {
      kind: "details",
      item: item.id,
      batch: b.id,
      meta: { label, location, expires, tags, prepared, mealEstimate },
    };
  }
  const {
    name,
    category,
    unit,
    policy,
    reserve,
    shopping,
    shoppingUnit,
    requestedCode,
    consume,
    mealsPerUnit,
  } = item;
  return {
    kind: previous ? "settings" : "create",
    item: item.id,
    fields: {
      name,
      category,
      unit,
      policy,
      reserve,
      shopping,
      shoppingUnit,
      requestedCode,
      consume,
      mealsPerUnit,
    },
  };
}
export function household(
  db: Firestore,
  list: string,
  uid: string,
  label: string,
  base = "",
  polling = false,
): Repository {
  const call = (body: unknown) => {
    if (getAuth(db.app).currentUser?.uid !== uid)
      throw Error("Session changed");
    return request(db, list, body, base);
  };
  const read = (): Promise<State> => call({ action: "read" });
  const recent = new Map<string, unknown>();
  return {
    label,
    subscribe(ok, fail) {
      let active = true;
      if (polling) {
        let timer: ReturnType<typeof setTimeout>;
        let since: number | undefined;
        async function refresh() {
          try {
            const s = await call({ action: "read", since });
            if (active && !s.unchanged) {
              since = s.revision;
              ok(s);
            }
          } catch (e) {
            since = undefined;
            if (active) fail(e as Error);
          }
          if (active) timer = setTimeout(refresh, 60000);
        }
        void refresh();
        return () => {
          active = false;
          clearTimeout(timer);
        };
      }
      const stop = onSnapshot(
        doc(db, "lists", list, "sync", "head"),
        { includeMetadataChanges: true },
        (snap) => {
          if (!snap.metadata.fromCache)
            read()
              .then((s) => active && ok(s))
              .catch((e) => active && fail(e));
        },
        fail,
      );
      return () => {
        active = false;
        stop();
      };
    },
    async commit(key, edit) {
      if (recent.has(key)) return call(recent.get(key));
      for (let attempt = 0; ; attempt++) {
        const state = await read(),
          cmd = command(state, edit(structuredClone(state)));
        const body = {
          action: "commit",
          revision: state.revision,
          key,
          command: cmd,
        };
        recent.set(key, body);
        if (recent.size > 64) recent.delete(recent.keys().next().value!);
        try {
          return await call(body);
        } catch (e: any) {
          if (e.status !== 409 || attempt >= 3 || cmd.kind === "process")
            throw e;
        }
      }
    },
  };
}
