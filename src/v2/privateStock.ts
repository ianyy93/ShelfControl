import {
  categories,
  id,
  knownUnit,
  migrateLegacy,
  today,
  type Item,
  type State,
} from "./domain";
import type { Repository } from "./repository";

type Row = Record<string, unknown>;
function check(valid: unknown): asserts valid {
  if (!valid)
    throw new Error(
      "Use one household’s stock JSON. Check the file format and item fields.",
    );
}
function row(x: unknown): Row {
  check(x && typeof x === "object" && !Array.isArray(x));
  return x as Row;
}
// Allowlist plain stock fields at every level. Never pass source IDs to the mapper.
function fields(r: Row, strings: string[], numbers: string[]) {
  const out: Row = {};
  for (const k of [...strings, ...numbers]) {
    const v = r[k];
    if (v == null) continue;
    check(
      strings.includes(k)
        ? typeof v === "string" && v.length <= 1000
        : typeof v === "number" && Number.isFinite(v),
    );
    out[k] = v;
  }
  return out;
}
function rows(v: unknown) {
  if (v == null) return [];
  check(Array.isArray(v) && v.length <= 5000);
  return v.map(row);
}
function strings(v: unknown) {
  if (v == null) return [];
  check(
    Array.isArray(v) &&
      v.every((s) => typeof s === "string" && s.length <= 200),
  );
  return v as string[];
}
function calendar(v: unknown) {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v);
  return Number.isFinite(d.valueOf()) && d.toISOString().slice(0, 10) === v;
}
function prepare(r: Row) {
  const raw = fields(
    r,
    [
      "name",
      "category",
      "unit",
      "inventoryUnit",
      "location",
      "createdAt",
      "updatedAt",
    ],
    ["inventoryQuantity", "unprocessedQuantity"],
  );
  check(
    typeof raw.name === "string" &&
      raw.name.trim() &&
      ("inventoryQuantity" in raw ||
        "inventoryEntries" in r ||
        "unprocessedQuantity" in raw),
  );
  const entries = rows(r.inventoryEntries).map(
    (e) =>
      ({
        ...fields(
          e,
          [
            "location",
            "unit",
            "expiryDate",
            "dateBought",
            "dateAdded",
            "label",
            "openedDate",
            "brand",
            "packageUnit",
          ],
          ["quantity", "amount", "packageSize"],
        ),
        ...(typeof e.isOpened === "boolean" ? { isOpened: e.isOpened } : {}),
        tags: strings(e.tags),
      }) as Row,
  );
  const prices = rows(r.priceHistory).map((p) => ({
    ...fields(
      p,
      ["date", "unitStr", "store", "currency"],
      ["price", "quantity", "dealPrice", "dealQuantity"],
    ),
    ...(typeof p.isDiscount === "boolean" ? { isDiscount: p.isDiscount } : {}),
  }));
  const activity = rows(r.activityHistory).map((a) =>
    fields(a, ["date", "type", "unit"], ["quantity"]),
  );
  const original = {
    ...raw,
    locations: strings(r.locations),
    inventoryEntries: entries,
    priceHistory: prices,
    activityHistory: activity,
  };
  const item = migrateLegacy(original);
  const issues = new Set<string>();
  if (!categories.includes(item.category) || item.category === "Other") {
    item.category = "Other";
    issues.add("Check category");
  }
  const mismatch =
    entries.length &&
    raw.inventoryQuantity != null &&
    Math.abs(
      entries.reduce((s, e) => s + Number(e.quantity ?? 0), 0) -
        Number(raw.inventoryQuantity),
    ) > 1e-8;
  if (mismatch) issues.add("Package total differs from batches");
  if (raw.unprocessedQuantity)
    issues.add("Unprocessed quantity retained in original only");
  if (!knownUnit(item.unit) || (!entries.length && raw.inventoryQuantity))
    issues.add("Check unit and contents");
  if (Number(raw.inventoryQuantity) < 0) issues.add("Check negative total");
  item.batches.forEach((b, index) => {
    const e = entries[index];
    if (
      mismatch ||
      !knownUnit(item.unit) ||
      !Number.isFinite(b.quantity) ||
      !e ||
      typeof e.unit !== "string" ||
      !knownUnit(e.unit)
    )
      b.quantity = null;
    if (b.quantity === null) issues.add("Confirm quantity and unit");
    if (b.expires && !calendar(b.expires)) {
      delete b.expires;
      b.quantity = null;
      issues.add("Check expiry before use");
    }
    if (b.bought && !calendar(b.bought)) {
      delete b.bought;
      issues.add("Check purchase date");
    }
  });
  return {
    item,
    issues: [...issues],
    prices: prices.length,
    activity: activity.length,
  };
}
export function readStock(text: string) {
  const file = row(
    JSON.parse(text, (key, value) => {
      if (
        /^(creatorId|ownerId|members|uid|userId|email|password|secret|apiKey|private_key|access_token|refresh_token|authorization|credentials)$/i.test(
          key,
        )
      )
        throw Error("Remove account fields before importing.");
      return value;
    }),
  );
  check(
    file.format === "shelfcontrol-stock-v1" ||
      (file.format === "shelfcontrol-legacy-inventory" && file.version === 1),
  );
  const source = rows(file.items);
  check(source.length > 0 && source.length <= 1000);
  const list = source[0].listId;
  check(list === undefined || (typeof list === "string" && list.trim()));
  check(source.every((r) => r.listId === list));
  const ids = source.map((r) => r.id).filter((x) => x !== undefined);
  check(new Set(ids).size === ids.length);
  return source.map(prepare);
}
export type CopyRow = ReturnType<typeof prepare>;

// Keep the private record separate from sample upgrades and cross-tab broadcasts.
// Identity + revision comparisons happen under the same lock as writes/removal.
type Snapshot = {
  plans?: [string, import("./reconcile").Plan][];
  schema: 1;
  generation: string;
  state: State;
};
function transaction(
  change?: (old: Snapshot | undefined) => Snapshot | undefined,
): Promise<Snapshot | undefined> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("shelf-private-stock", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("copy");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result,
        tx = db.transaction("copy", "readwrite"),
        store = tx.objectStore("copy"),
        read = store.get(1);
      let next: Snapshot | undefined;
      read.onsuccess = () => {
        try {
          const old = read.result;
          if (old !== undefined && old?.schema !== 1)
            throw Error(
              "Unsupported private copy. Use the matching app version.",
            );
          next = change ? change(old) : old;
          if (change) {
            if (next) store.put(next, 1);
            else store.delete(1);
          }
        } catch (e) {
          tx.abort();
          reject(e);
        }
      };
      tx.oncomplete = () => {
        db.close();
        resolve(next);
      };
      tx.onabort = () => {
        db.close();
        reject(Error("Private storage unavailable. No changes saved."));
      };
    };
  });
}
export async function openCopy(items?: Item[]) {
  const snapshot = await transaction(
    items
      ? (old) => {
          if (old || !items.length)
            throw Error("Cannot replace a private copy. Reload and review.");
          return {
            schema: 1,
            generation: id(),
            state: {
              items,
              revision: 0,
              plannedMeals: 0,
              plannedSoups: 0,
              nextShop: today(),
              purchases: [],
              history: [],
            },
          };
        }
      : undefined,
  );
  if (!snapshot) return;
  let current = snapshot;
  function verify(old?: Snapshot) {
    if (
      old?.generation !== current.generation ||
      old.state.revision !== current.state.revision
    )
      throw Error(
        "Private copy changed in another tab. Reload before editing.",
      );
  }
  const repo: Repository = {
    label: "PRIVATE COPY · Local",
    async savedCopy() {
      const old=await transaction()
      verify(old)
      return old!.state
    },
    reviewDraft: {
      read: () => current.plans ?? [],
      async write(plans) {
        const saved = await transaction((old) => {
          verify(old);
          return { ...old!, plans };
        });
        if (saved && current.state.revision === saved.state.revision)
          current = saved;
      },
    },
    subscribe(ok) {
      ok(current.state);
      return () => {};
    },
    async commit(_key, edit) {
      const saved = await transaction((old) => {
        verify(old);
        return { ...old!, state: edit(structuredClone(current.state)) };
      });
      current = saved!;
      return current.state;
    },
  };
  return {
    repo,
    remove: async () => {
      await transaction((old) => {
        verify(old);
        return undefined;
      });
    },
  };
}
