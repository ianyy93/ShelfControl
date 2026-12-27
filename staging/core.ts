import { seedEmpty, foundStock, countBatch } from "../src/v2/portable";
import type {
  Firestore,
  DocumentReference,
  Transaction,
} from "firebase-admin/firestore";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { assistant, today, type State } from "../src/v2/domain";
import { execute, key } from "./commands";
const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value))
    return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object")
    return (
      "{" +
      Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => JSON.stringify(k) + ":" + canonicalJson(v))
        .join(",") +
      "}"
    );
  return JSON.stringify(value);
};
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export function chunks(s: State) {
  // V3 reads concatenate bytes. Stable item boundaries prevent an early
  // quantity edit from shifting every following chunk. Fall back to dense
  // packing for large histories or unusually large groups.
  if (s.items.length >= 100 && s.items.length <= 500) {
    const { items, ...rest } = s;
    const parts: Buffer[] = [];
    for (let n = 0; n < items.length; n += 50) {
      const group = JSON.stringify(items.slice(n, n + 50));
      parts.push(Buffer.from((n ? "," : '{"items":[') + group.slice(1, -1)));
    }
    const tail = Buffer.from("]," + JSON.stringify(rest).slice(1));
    for (let n = 0; n < tail.length; n += 65536)
      parts.push(tail.subarray(n, n + 65536));
    if (
      parts.length <= 12 &&
      parts.every((p) => p.length <= 65536) &&
      parts.length <=
        Math.ceil(parts.reduce((a, p) => a + p.length, 0) / 65536) + 3
    )
      return parts;
  }
  const buf = Buffer.from(JSON.stringify(s));
  assert(buf.length <= 32 * 65536);
  return Array.from({ length: Math.ceil(buf.length / 65536) }, (_, i) =>
    buf.subarray(i * 65536, (i + 1) * 65536),
  );
}
const head = (list: DocumentReference) => list.collection("sync").doc("head");
function write(
  tx: Transaction,
  list: DocumentReference,
  s: State,
  previous: Buffer[] = [],
) {
  const data = chunks(s);
  data.forEach((bytes, i) => {
    if (!previous[i]?.equals(bytes))
      tx.set(list.collection("chunks").doc(String(i)), { bytes });
  });
  for (let i = data.length; i < previous.length; i++)
    tx.delete(list.collection("chunks").doc(String(i)));
  tx.set(head(list), {
    version: 3,
    revision: s.revision,
    count: data.length,
    active: true,
  });
  return data;
}
async function load(
  tx: Transaction,
  list: DocumentReference,
  allowPaused = false,
) {
  const h = await tx.get(head(list));
  assert(
    h.get("version") === 3 &&
      (allowPaused || h.get("active")) &&
      h.get("count") <= 32,
  );
  const docs = await tx.getAll(
    ...Array.from({ length: h.get("count") }, (_, i) =>
      list.collection("chunks").doc(String(i)),
    ),
  );
  const buffers: Buffer[] = docs.map((d) => d.get("bytes"));
  const state: State = JSON.parse(Buffer.concat(buffers).toString());
  assert(state.revision === h.get("revision"));
  return { state, buffers };
}
export async function convertSnapshot(
  db: Firestore,
  house: string,
  mode: "dry" | "apply" | "rollback" | "resume",
) {
  const list = db.doc("lists/" + key.parse(house));
  return db.runTransaction(async (tx) => {
    const old = await tx.get(list.collection("v2").doc("current")),
      h = await tx.get(head(list));
    assert(old.get("version") === 2 && old.get("active"));
    const s = old.get("state");
    assert(s.revision === old.get("revision"));
    const count = chunks(s).length;
    if (mode === "dry") return count;
    if (!h.exists) {
      assert(mode === "apply");
      write(tx, list, s);
      return count;
    }
    const current = await load(tx, list, true);
    if (current.state.revision === s.revision)
      assert.deepEqual(current.state, s);
    if (mode !== "apply") tx.update(h.ref, { active: mode === "resume" });
    return current.buffers.length;
  });
}
export class Forbidden extends Error {}
export class Conflict extends Error {}
export async function handle(
  db: Firestore,
  uid: string,
  house: string,
  body: any,
  encoded?: WeakMap<object, Buffer[]>,
) {
  if (body.action === "create") {
    assert(
      typeof body.name === "string" &&
        body.name.trim() &&
        body.name.length <= 80,
    );
    const intent = key.parse(body.key);
    const ref = db.doc("lists/h_" + hash(JSON.stringify([uid, intent])));
    await db.runTransaction(
      async (tx) => {
        const prior = await tx.get(ref);
        if (prior.exists) {
          if (
            prior.get("ownerId") !== uid ||
            prior.get("name") !== body.name.trim()
          )
            throw new Conflict();
          return;
        }
        tx.create(ref, {
          name: body.name.trim(),
          ownerId: uid,
          members: [uid],
          createdAt: new Date(),
        });
        write(tx, ref, {
          revision: 0,
          items: [],
          history: [],
          purchases: [],
          plannedMeals: 5,
          plannedSoups: 0,
          nextShop: today(),
        });
      },
      { maxAttempts: 3 },
    );
    return { house: ref.id };
  }
  const list = db.doc("lists/" + key.parse(house));
  return db.runTransaction(
    async (tx) => {
      const doc = await tx.get(list),
        members: string[] = doc.get("members") || [],
        owner = doc.get("ownerId") === uid;
      const invite = list.collection("invites");
      if (body.action === "join") {
        const ref = invite.doc(hash(key.parse(body.token))),
          ticket = await tx.get(ref);
        if (
          (await tx.get(invite.doc(hash(uid)))).get("latest") !==
            hash(body.token) ||
          !ticket.exists ||
          ticket.get("uid") !== uid ||
          ticket.get("expires") < Date.now() ||
          members.includes(uid) ||
          members.length >= 20
        )
          throw new Forbidden();
        tx.delete(ref);
        tx.update(list, { members: [...members, uid] });
        return {};
      }
      if (!members.includes(uid)) throw new Forbidden();
      if (body.action === "cancel") {
        if (!owner) throw new Forbidden();
        tx.delete(invite.doc(hash(key.parse(body.target))));
        return {};
      }
      if (body.action === "invite") {
        const target = key.parse(body.target);
        if (!owner || members.includes(target)) throw new Forbidden();
        const token = randomUUID();
        tx.set(invite.doc(hash(target)), { latest: hash(token) });
        tx.set(invite.doc(hash(token)), {
          uid: target,
          expires: Date.now() + 900000,
        });
        return { token };
      }
      if (body.action === "remove" || body.action === "leave") {
        const target = body.action === "leave" ? uid : key.parse(body.target);
        if (
          (!owner && target !== uid) ||
          doc.get("ownerId") === target ||
          !members.includes(target)
        )
          throw new Forbidden();
        tx.update(list, { members: members.filter((x) => x !== target) });
        tx.delete(invite.doc(hash(target)));
        return {};
      }
      if (body.action === "authorize") return {};
      if (body.action === "read" && Number.isSafeInteger(body.since)) {
        const h = await tx.get(head(list));
        if (
          h.get("active") &&
          h.get("version") === 3 &&
          h.get("revision") === body.since
        )
          return { unchanged: true };
      }
      const { state, buffers } = await load(tx, list);
      if (body.action === "draft")
        return assistant(JSON.stringify(body.receipt), state);
      if (body.action === "read") {
        encoded?.set(state, buffers);
        return state;
      }
      assert(body.action === "commit");
      const marker = list.collection("commands").doc(key.parse(body.key)),
        [prior, legacy] = await tx.getAll(
          marker,
          list.collection("operations").doc(body.key),
        );
      // V2 markers lack command digests. Never replay them as new writes.
      if (legacy.exists) throw new Conflict();
      const cmd = body.command;
      if (cmd?.kind === "transfer" && !owner) throw new Forbidden();
      const digest = hash(
        cmd?.kind === "transfer" ? JSON.stringify(cmd) : canonicalJson(cmd),
      );
      if (prior.exists) {
        if (
          prior.get("uid") !== uid ||
          (prior.get("digest") !== digest &&
            prior.get("digest") !== hash(JSON.stringify(body.command)))
        )
          throw new Conflict();
        return state;
      }
      if (state.revision !== body.revision) throw new Conflict();
      let next: State;
      if (cmd.kind === "transfer") {
        assert(
          cmd.confirmHouse === house &&
            cmd.confirmDigest === cmd.file.digest &&
            body.revision === 0,
        );
        next = await seedEmpty(state, cmd.file);
      } else if (cmd.kind === "found") {
        next = foundStock(state, cmd.revision, cmd.data);
      } else if (cmd.kind === "physical") {
        next = countBatch(
          state,
          cmd.item,
          cmd.batch,
          cmd.quantity,
          cmd.revision,
        );
      } else next = execute(state, body.command);
      assert(next.revision === state.revision + 1);
      const written = write(tx, list, next, buffers);
      encoded?.set(next, written);
      tx.create(marker, {
        uid,
        digest,
        revision: next.revision,
        time: Date.now(),
      });
      return next;
    },
    { maxAttempts: 3 },
  );
}
