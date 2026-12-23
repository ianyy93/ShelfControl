import {
  getDocFromServer,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  type Firestore,
} from "firebase/firestore";
import { categories, validDate, type Edit, type State } from "./domain";
export type Repository = {
  label: string;
  subscribe: (ok: (s: State) => void, fail: (e: Error) => void) => () => void;
  commit: (key: string, edit: Edit) => Promise<State>;
};
function check(state: State, previous?: State) {
  const unique = (values: string[]) =>
    values.every(Boolean) && new Set(values).size === values.length;
  const amount = (n: number) => Number.isFinite(n) && n >= 0;
  if (
    !Number.isSafeInteger(state.revision) ||
    !validDate(state.nextShop) ||
    !unique(state.items.map((i) => i.id)) ||
    !unique(state.purchases.map((p) => p.id)) ||
    !unique(state.items.flatMap((i) => i.batches.map((b) => b.id))) ||
    state.items.some(
      (i) =>
        !i.name.trim() ||
        !i.unit.trim() ||
        !categories.includes(i.category) ||
        !amount(i.shopping) ||
        !amount(i.reserve) ||
        i.batches.some((b) => b.quantity !== null && !amount(b.quantity)),
    )
  )
    throw Error("Invalid household state");
  if (previous) {
    if (state.revision !== previous.revision + 1)
      throw Error("Invalid revision");
    for (const k of ["history", "events", "purchases"] as const) {
      const before = previous[k] ?? [];
      if (
        JSON.stringify(before) !==
        JSON.stringify((state[k] ?? []).slice(0, before.length))
      )
        throw Error("Existing history must be preserved");
    }
  }
  if (new TextEncoder().encode(JSON.stringify(state)).length > 600000)
    throw Error("Staging snapshot capacity reached");
  return state;
}
export function household(
  db: Firestore,
  list: string,
  uid: string,
  label: string,
): Repository {
  const ref = doc(db, "lists", list, "v2", "current");
  function decode(d: any) {
    if (d?.version !== 2 || !d.active || d.revision !== d.state?.revision)
      throw Error("Household unavailable or migration paused");
    return check(d.state);
  }
  return {
    label,
    subscribe(ok, fail) {
      return onSnapshot(
        ref,
        { includeMetadataChanges: true },
        (snap) => {
          if (snap.metadata.hasPendingWrites || snap.metadata.fromCache) return;
          try {
            ok(decode(snap.data()));
          } catch (e) {
            fail(e as Error);
          }
        },
        fail,
      );
    },
    async commit(key, edit) {
      const marker = doc(db, "lists", list, "operations", key);
      // The emulator can evaluate the revision rule before reporting contention.
      for (let attempt = 0; ; attempt++) {
        let readRevision: number | undefined;
        try {
          return await runTransaction(db, async (tx) => {
            const snapshot = await tx.get(ref),
              previous = decode(snapshot.data()),
              operation = await tx.get(marker);
            readRevision = previous.revision;
            if (operation.exists()) {
              if (operation.get("actor") !== uid)
                throw Error("Operation conflict");
              return previous;
            }
            const next = check(edit(structuredClone(previous)), previous);
            const payload = {
              version: 2,
              active: true,
              op: key,
              actor: uid,
              time: serverTimestamp(),
              revision: next.revision,
              state: JSON.parse(JSON.stringify(next)),
            };
            tx.set(marker, payload);
            tx.set(ref, payload);
            return next;
          });
        } catch (error: any) {
          if (
            attempt >= 3 ||
            error.code !== "permission-denied" ||
            readRevision === undefined
          )
            throw error;
          const fresh = decode((await getDocFromServer(ref)).data());
          if (fresh.revision <= readRevision) throw error;
        }
      }
    },
  };
}
