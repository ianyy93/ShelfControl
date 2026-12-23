import { convertSnapshot, db, handle, chunks, Forbidden } from "./store";
import { sample } from "../src/v2/sample";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
async function check() {
  const created = await handle("alice", "", {
    action: "create",
    name: "Local test",
  });
  assert("house" in created);
  assert.deepEqual(
    ((await handle("alice", created.house, { action: "read" })) as any).items,
    [],
  );
  const uid = "alice",
    house = randomUUID(),
    list = db.doc("lists/" + house),
    old = list.collection("v2").doc("current");
  const state = JSON.parse(
    JSON.stringify({
      ...sample,
      history: Array.from({ length: 1200 }, (_, i) => ({
        id: String(i),
        date: "2026-01-01",
        description: "Stored five portions of soup · " + i,
      })),
    }),
  );
  await list.create({
    members: [uid],
    ownerId: uid,
    name: "Migration fixture",
  });
  await old.create({ state, version: 2, active: true, revision: 0 });
  const read = () => handle(uid, house, { action: "read" });
  const n = await convertSnapshot(house, "dry");
  assert(n > 1);
  assert.equal((await list.collection("sync").doc("head").get()).exists, false);
  assert.equal(await convertSnapshot(house, "apply"), n);
  assert.deepEqual(await read(), state);
  const op = {
    action: "commit",
    key: randomUUID(),
    revision: 0,
    command: {
      kind: "plan",
      plannedMeals: 7,
      plannedSoups: 1,
      nextShop: "2026-01-05",
    },
  };
  const oldKey = randomUUID();
  await list.collection("operations").doc(oldKey).create({ revision: 0 });
  await assert.rejects(handle(uid, house, { ...op, key: oldKey }));
  const updated = await handle(uid, house, op);
  assert.deepEqual(await handle(uid, house, op), updated);
  await convertSnapshot(house, "rollback");
  await assert.rejects(read);
  await assert.rejects(
    handle(uid, house, { ...op, key: randomUUID(), revision: 1 }),
  );
  await convertSnapshot(house, "apply");
  await assert.rejects(read);
  assert.deepEqual((await old.get()).get("state"), state);
  await convertSnapshot(house, "resume");
  assert.deepEqual(await read(), updated);
  assert.throws(() => chunks({ ...state, extra: "a".repeat(2097153) }));
  const invite = await handle(uid, house, { action: "invite", target: "bob" });
  assert("token" in invite);
  await handle("bob", house, { action: "join", token: invite.token });
  await handle("bob", house, { action: "leave" });
  await assert.rejects(handle("bob", house, { action: "read" }), Forbidden);
  console.log("PASS multi-document migration and rollback", n);
}
check()
  .then(() => process.exit())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
