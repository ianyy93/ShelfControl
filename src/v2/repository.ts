import { doc, onSnapshot, type Firestore } from "firebase/firestore";
import { getAuth } from "firebase/auth";
import type { Edit, State } from "./domain";
const reasons = [
  "lookup-timeout",
  "lookup-network",
  "lookup-429",
  "lookup-5xx",
  "jwks-timeout",
  "d1",
];
export function statusHint(e: unknown) {
  const code = (e as RepoError)?.diagnostic;
  return code && reasons.includes(code) ? " (" + code + ")" : "";
}
export type RepoError = Error & {
  diagnostic?: string;
  status?: number;
  authError?: boolean;
  ambiguous?: boolean;
  stage?: "read" | "commit";
};
export type Repository = {
  house?: string;
  savedCopy?: () => Promise<State>;
  reviewDraft?: {
    read: () => [string, import("./reconcile").Plan][];
    write: (plans: [string, import("./reconcile").Plan][]) => Promise<void>;
  };
  label: string;
  subscribe: (
    ok: (s: State) => void,
    fail: (e: RepoError) => void,
    onSync?: (e: RepoError | null) => void,
  ) => () => void;
  commit: (key: string, edit: Edit) => Promise<State>;
  retry?: (key: string) => Promise<State>;
  refresh?: () => Promise<State>;
  clearPending?: (key?: string) => void;
};
function repoError(
  message: string,
  meta: Omit<RepoError, "name" | "message"> = {},
): RepoError {
  return Object.assign(new Error(message), meta);
}
export function isAuthError(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const err = e as RepoError & { code?: string };
  return (
    err.authError === true ||
    err.status === 401 ||
    err.status === 403 ||
    err.code === "permission-denied" ||
    err.code === "unauthenticated"
  );
}
export async function request(
  db: Firestore,
  list: string,
  body: unknown,
  base = "",
) {
  const user = getAuth(db.app).currentUser;
  if (!user)
    throw repoError("Please sign in", {
      status: 401,
      authError: true,
      ambiguous: false,
    });
  let token: string;
  try {
    token = await user.getIdToken();
  } catch (e) {
    if ((e as { code?: string }).code === "auth/network-request-failed")
      throw repoError("Connection interrupted before submitting.", {
        ambiguous: false,
      });
    throw repoError("Sign in again", { authError: true, status: 401 });
  }
  if (getAuth(db.app).currentUser?.uid !== user.uid)
    throw repoError("Session changed", { authError: true, status: 401 });
  let r: Response;
  try {
    r = await fetch(base + "/api/household", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
        "X-Household": list,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw repoError(
      "Connection interrupted. Outcome may be uncertain — check History or retry the same action.",
      { ambiguous: true },
    );
  }
  if (!r.ok) {
    if (r.status === 401 || r.status === 403)
      throw repoError("Access denied", {
        status: r.status,
        authError: true,
        ambiguous: false,
      });
    if (r.status === 409)
      throw repoError("Stock changed. Review again.", {
        status: r.status,
        ambiguous: false,
      });
    if (r.status === 429)
      throw repoError("Service limit reached. Wait a moment before retrying.", {
        status: r.status,
        ambiguous: false,
      });
    if (r.status >= 500)
      throw repoError(
        "Service limit or error. Check History before retrying the same action.",
        {
          status: r.status,
          diagnostic:
            r.status === 503
              ? (r.headers.get("X-Shelf-Status") ?? undefined)
              : undefined,
          ambiguous: true,
        },
      );
    throw repoError("Check the entry or connection.", {
      status: r.status,
      ambiguous: false,
    });
  }
  try {
    const result = await r.json();
    const action = (body as { action?: string }).action;
    if (
      action === "lists"
        ? !Array.isArray(result)
        : !result || typeof result !== "object"
    )
      throw Error();
    if (
      (action === "commit" || action === "read") &&
      !(action === "read" && result.unchanged === true) &&
      (!Number.isSafeInteger(result.revision) ||
        !Array.isArray(result.items) ||
        !Array.isArray(result.history) ||
        !Array.isArray(result.purchases))
    )
      throw Error();
    return result;
  } catch {
    throw repoError("Incomplete response. Check History before retrying.", {
      ambiguous: true,
    });
  }
}
function command(s: State, next: State) {
  if (JSON.stringify(s.targets) !== JSON.stringify(next.targets)) {
    const target = next.targets!.at(-1)!;
    return { kind: "target", target };
  }
  if (next.purchases.length > s.purchases.length)
    return { kind: "purchase", receipt: next.purchases.at(-1) };
  if ((next.events?.length || 0) > (s.events?.length || 0)) {
    const e: any = next.events!.at(-1);
    if (e.op)
      return { kind: "batch", item: e.itemId, batch: e.batchId, op: e.op };
    return {
      kind: "process",
      ...(e.verified ? { verified: e.verified } : {}),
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
      meta: {
        label,
        location,
        expires,
        tags,
        prepared,
        mealEstimate,
        retail: b.retail,
      },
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
    prep,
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
      prep,
      mealsPerUnit,
    },
  };
}
type StoredCommit = {
  body: { action: "commit"; revision: number; key: string; command: unknown };
  ambiguous: boolean;
};
export function household(
  db: Firestore,
  list: string,
  uid: string,
  label: string,
  base = "",
  polling = false,
): Repository {
  const recent = new Map<string, StoredCommit>();
  const call = (body: unknown) => {
    if (getAuth(db.app).currentUser?.uid !== uid) {
      recent.clear();
      throw repoError("Session changed", {
        status: 401,
        authError: true,
        ambiguous: false,
      });
    }
    return request(db, list, body, base);
  };
  let snapshot: State | undefined;
  const read = async (): Promise<State> => {
    const cached = snapshot;
    const response = await call({ action: "read", since: cached?.revision });
    if (cached && response.unchanged === true) return cached;
    return response;
  };
  const evictIfNeeded = () => {
    if (recent.size < 64) return;
    for (const [k, v] of recent) {
      if (!v.ambiguous) {
        recent.delete(k);
        return;
      }
    }
  };
  const replay = async (key: string): Promise<State> => {
    const entry = recent.get(key);
    if (!entry)
      throw repoError("No pending command found for that operation key.", {
        ambiguous: false,
      });
    try {
      const res = await call(entry.body);
      entry.ambiguous = false;
      return res;
    } catch (e) {
      if (isAuthError(e)) {
        recent.clear();
        throw e;
      }
      const err = e as RepoError;
      if (entry.ambiguous && err.status !== 409) err.ambiguous = true;
      if (err.ambiguous || err.status === 429) {
        throw Object.assign(err, { stage: "commit" as const });
      }
      recent.delete(key);
      throw Object.assign(err, { stage: "commit" as const });
    }
  };
  return {
    label,
    house: list,
    refresh: () => read(),
    clearPending(key?: string) {
      if (key) recent.delete(key);
      else recent.clear();
    },
    retry: replay,
    subscribe(ok, fail, onSync) {
      let active = true;
      const reportTransient = (e: RepoError) => {
        if (onSync) onSync(e);
        else fail(e);
      };
      if (polling) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        let since: number | undefined;
        let inFlight = false;
        let failures = 0;
        const hidden = () => typeof document !== "undefined" && document.hidden;
        const schedule = () => {
          if (!active || hidden()) return;
          clearTimeout(timer);
          const delay =
            failures === 0 ? 60000 : Math.min(60000 * 2 ** failures, 300000);
          timer = setTimeout(() => void refresh(), delay);
        };
        async function refresh() {
          if (!active || inFlight || hidden()) return;
          inFlight = true;
          clearTimeout(timer);
          try {
            const s = await call({ action: "read", since });
            if (!active) return;
            failures = 0;
            onSync?.(null);
            if (!s.unchanged) {
              since = s.revision;
              snapshot = structuredClone(s);
              ok(s);
            }
            schedule();
          } catch (e) {
            if (!active) return;
            const err = e as RepoError;
            since = undefined;
            if (isAuthError(err)) {
              active = false;
              snapshot = undefined;
              recent.clear();
              clearTimeout(timer);
              fail(err);
              return;
            }
            failures = Math.min(failures + 1, 3);
            reportTransient(err);
            schedule();
          } finally {
            inFlight = false;
          }
        }
        const onVisible = () => {
          if (hidden()) clearTimeout(timer);
          else void refresh();
        };
        const onOnline = () => void refresh();
        if (typeof document !== "undefined")
          document.addEventListener("visibilitychange", onVisible);
        if (typeof window !== "undefined")
          window.addEventListener("online", onOnline);
        void refresh();
        return () => {
          active = false;
          snapshot = undefined;
          clearTimeout(timer);
          if (typeof document !== "undefined")
            document.removeEventListener("visibilitychange", onVisible);
          if (typeof window !== "undefined")
            window.removeEventListener("online", onOnline);
        };
      }
      const stop = onSnapshot(
        doc(db, "lists", list, "sync", "head"),
        { includeMetadataChanges: true },
        (snap) => {
          if (!snap.metadata.fromCache)
            read()
              .then((s) => {
                if (!active) return;
                onSync?.(null);
                ok(s);
              })
              .catch((e) => {
                if (!active) return;
                if (isAuthError(e)) {
                  active = false;
                  recent.clear();
                  fail(e as RepoError);
                } else reportTransient(e as RepoError);
              });
        },
        (e) => {
          if (!active) return;
          if (isAuthError(e)) {
            active = false;
            recent.clear();
            fail(
              Object.assign(new Error("Access denied"), {
                status: 403,
                authError: true,
              }),
            );
          } else reportTransient(e as RepoError);
        },
      );
      return () => {
        active = false;
        stop();
      };
    },
    async commit(key, edit) {
      if (recent.has(key)) return replay(key);
      let firstCmdJson = "";
      for (let attempt = 0; ; attempt++) {
        let state: State;
        try {
          state = await read();
        } catch (e) {
          if (isAuthError(e)) {
            recent.clear();
            throw e;
          }
          throw Object.assign(e as RepoError, {
            stage: "read" as const,
            ambiguous: false,
          });
        }
        const special = (
          edit as Edit & {
            special?: {
              revision: number;
              kind: "physical" | "transfer" | "found";
              item?: string;
            };
          }
        ).special;
        if (special && special.revision !== state.revision)
          throw Error("Stock changed. Refresh before confirming.");
        const cmd = special ?? command(state, edit(structuredClone(state)));
        // Only a definite revision conflict permits rebasing. Compare list
        // increments by delta, and batch edits against the selected batch.
        const previous = state.items.find((i) => i.id === cmd.item);
        const cmdJson = JSON.stringify(
          cmd.kind === "settings" && previous && cmd.fields
            ? {
                ...cmd,
                fields: {
                  ...cmd.fields,
                  shopping: cmd.fields.shopping - previous.shopping,
                },
              }
            : cmd.kind === "batch"
              ? {
                  cmd,
                  original: previous?.batches.find((b) => b.id === cmd.batch),
                }
              : cmd,
        );
        if (attempt === 0) firstCmdJson = cmdJson;
        else if (cmdJson !== firstCmdJson)
          throw repoError("Stock changed. Review again.", {
            status: 409,
            ambiguous: false,
            stage: "commit",
          });
        const body = {
          action: "commit" as const,
          revision: state.revision,
          key,
          command: cmd,
        };
        evictIfNeeded();
        recent.set(key, { body: structuredClone(body), ambiguous: false });
        try {
          const saved = await call(body);
          if (polling) snapshot = structuredClone(saved);
          return saved;
        } catch (e) {
          const err = e as RepoError;
          if (isAuthError(err)) {
            recent.clear();
            throw err;
          }
          if (err.ambiguous) {
            const stored = recent.get(key);
            if (stored) stored.ambiguous = true;
            throw Object.assign(err, { stage: "commit" as const });
          }
          if (err.status === 429) {
            throw Object.assign(err, { stage: "commit" as const });
          }
          recent.delete(key);
          if (err.status !== 409 || attempt >= 3 || cmd.kind === "process")
            throw Object.assign(err, { stage: "commit" as const });
        }
      }
    },
  };
}
