import { Conflict } from "../core";
import { Buffer } from "node:buffer";
import assert from "node:assert/strict";
// Only the document primitives exercised by core. Every mutation advances the
// household epoch in the same atomic batch, including membership changes.
function ref(path) {
  return {
    path,
    id: path.split("/").at(-1),
    collection: (name) => ({
      doc: (id = crypto.randomUUID()) => ref(path + "/" + name + "/" + id),
    }),
  };
}
export function database(db) {
  // One adapter per invocation. Count each prepared batch entry too.
  let prepared = 0;
  const sql = (q, ...args) => {
    if (++prepared > 48) throw new Error("D1_query budget exhausted");
    return db.prepare(q).bind(...args);
  };
  return {
    doc: ref,
    collection: (name) => ({
      doc: () => ref(name + "/" + crypto.randomUUID()),
    }),
    async runTransaction(fn) {
      for (let attempt = 0; attempt < 3; attempt++) {
        let house, epoch;
        const writes = [];
        const check = (r) => {
          const h = r.path.split("/")[1];
          house ??= h;
          assert(h === house && r.path.startsWith("lists/"));
        };
        const version = async () =>
          (await sql("SELECT version FROM epochs WHERE house=?", house).first())
            ?.version ?? 0;
        // Read the epoch and initial membership/head in one SQLite snapshot.
        // Cache only within this transaction attempt. The final epoch guard
        // still covers every read, including reads made after this query.
        const cache = new Map();
        const getAll = async (...refs) => {
          refs.forEach(check);
          const missing = refs
            .map((r) => r.path)
            .filter((path) => !cache.has(path));
          const first = epoch === undefined;
          if (first && missing.includes("lists/" + house))
            missing.push("lists/" + house + "/sync/head");
          if (missing.length) {
            const rows = await sql(
              "SELECT path,value FROM docs WHERE path IN (" +
                missing.map(() => "?").join(",") +
                ")" +
                (first
                  ? " UNION ALL SELECT NULL,COALESCE((SELECT version FROM epochs WHERE house=?),0)"
                  : ""),
              ...missing,
              ...(first ? [house] : []),
            ).all();
            if (first) {
              epoch = rows.results.find((x) => x.path === null)?.value;
              assert(Number.isSafeInteger(epoch));
            }
            for (const path of missing)
              cache.set(
                path,
                rows.results.find((x) => x.path === path),
              );
          }
          return refs.map((r) => {
            const row = cache.get(r.path);
            const data = row ? JSON.parse(row.value) : {};
            return {
              ref: r,
              exists: !!row,
              get: (k) =>
                k === "bytes" ? Buffer.from(data.bytes, "base64") : data[k],
            };
          });
        };
        const add = (q, r, value) => {
          check(r);
          writes.push(
            sql(
              q,
              r.path,
              JSON.stringify(
                value.bytes ? { bytes: value.bytes.toString("base64") } : value,
              ),
            ),
          );
        };
        const tx = {
          getAll,
          get: async (r) => (await getAll(r))[0],
          set: (r, v) =>
            add("INSERT OR REPLACE INTO docs(path,value) VALUES(?,?)", r, v),
          create: (r, v) =>
            add("INSERT INTO docs(path,value) VALUES(?,?)", r, v),
          update: (r, v) => {
            check(r);
            writes.push(
              sql(
                "UPDATE docs SET value=json_patch(value,?) WHERE path=?",
                JSON.stringify(v),
                r.path,
              ),
            );
          },
          delete: (r) => {
            check(r);
            writes.push(sql("DELETE FROM docs WHERE path=?", r.path));
          },
        };
        let result;
        try {
          result = await fn(tx);
        } catch (e) {
          if (epoch !== undefined && (await version()) !== epoch) continue;
          throw e;
        }
        if (!writes.length) {
          if ((await version()) === epoch) return result;
          continue;
        }
        epoch ??= 0;
        // A stale writer violates NOT NULL, rolling back every statement.
        assert(writes.length <= 16, "Free staging transaction limit");
        const guard = sql(
          "INSERT INTO epochs VALUES(?,1) ON CONFLICT(house) DO UPDATE SET version=CASE WHEN version=? THEN version+1 ELSE NULL END",
          house,
          epoch,
        );
        try {
          await db.batch([guard, ...writes]);
          return result;
        } catch (e) {
          if ((await version()) === epoch) throw e;
        }
      }
      throw new Conflict();
    },
  };
}
