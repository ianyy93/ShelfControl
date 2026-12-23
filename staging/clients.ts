import assert from "node:assert/strict";
import { initializeApp } from "firebase/app";
import {
  getAuth,
  connectAuthEmulator,
  signInWithEmailAndPassword,
} from "firebase/auth";
import {
  getFirestore,
  connectFirestoreEmulator,
  getDoc,
  doc,
  updateDoc,
} from "firebase/firestore";
import { household } from "../src/v2/repository";
import {
  editItem,
  changeBatch,
  recordPurchase,
  processStock,
  id,
  stock,
} from "../src/v2/domain";
import { sampleReceipt } from "../src/v2/sample";
async function client(name: string) {
  const app = initializeApp(
    { projectId: "demo-shelfcontrol", apiKey: "demo-only" },
    name,
  );
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
  await signInWithEmailAndPassword(
    auth,
    name + "@example.invalid",
    "demo-only",
  );
  return {
    db,
    ref: doc(db, "lists/shared/v2/current"),
    repo: household(db, "shared", name, "shared"),
  };
}
async function run() {
  const [a, b, c] = await Promise.all(["alice", "bob", "carol"].map(client));
  const denied = (p: Promise<unknown>) =>
    assert.rejects(p, (e: any) => e.code === "permission-denied");
  await denied(getDoc(c.ref));
  await denied(updateDoc(c.ref, { revision: 99 }));
  await denied(updateDoc(doc(c.db, "lists/shared"), { members: ["carol"] }));
  await denied(getDoc(doc(a.db, "lists/shared/backups/v1")));
  await denied(updateDoc(a.ref, { revision: 99 }));
  const before = (await getDoc(a.ref)).get("state");
  const op = id(),
    inc = editItem("noodles", "List", (i) => i.shopping++);
  await Promise.all([a.repo.commit(op, inc), b.repo.commit(id(), inc)]);
  const s = await a.repo.commit(op, inc);
  assert.equal(s.revision, before.revision + 2);
  assert.equal(
    s.items.find((i) => i.id === "noodles")!.shopping,
    before.items.find((i: any) => i.id === "noodles").shopping + 2,
  );
  const order = {
    ...sampleReceipt,
    id: id(),
    store: id(),
    lines: [
      {
        ...sampleReceipt.lines[0],
        id: id(),
        itemId: "noodles",
        name: "Instant noodles",
        inventoryUnit: "pack",
        inventoryQuantity: 8,
        purchaseUnit: "bag",
        purchased: 2,
        packsPerBag: 4,
        pending: "noodles",
      },
    ],
  };
  const results = await Promise.allSettled(
    [a, b].map((x) => x.repo.commit(id(), (v) => recordPurchase(v, order))),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const prep = id(),
    next = await b.repo.commit(prep, (v) =>
      processStock(
        v,
        s.revision + 1,
        "noodles",
        order.lines[0].id,
        "noodles",
        8,
        0,
        [{ quantity: 8, label: "Shelf", location: "Pantry" }],
      ),
    );
  const batch = next.items.find((i) => i.id === "noodles")!.batches.at(-1)!;
  const split = id(),
    newId = id();
  await a.repo.commit(split, (v) =>
    changeBatch(v, "noodles", batch.id, {
      kind: "split",
      quantity: 3,
      newId,
      label: "Spare",
      location: "Box",
    }),
  );
  const move = id(),
    consume = id();
  await Promise.all([
    a.repo.commit(move, (v) =>
      changeBatch(v, "noodles", newId, { kind: "move", location: "Upstairs" }),
    ),
    b.repo.commit(consume, (v) =>
      changeBatch(v, "noodles", batch.id, { kind: "consume", quantity: 1 }),
    ),
  ]);
  for (const [user, key] of [
    [b, prep],
    [a, split],
    [a, move],
    [b, consume],
  ] as const)
    await user.repo.commit(key, () => {
      throw Error("replay executed");
    });
  const final = (await getDoc(b.ref)).get("state"),
    i = final.items.find((x: any) => x.id === "noodles");
  assert.equal(final.revision, before.revision + 7);
  assert.equal(
    stock(i).quantity,
    stock(before.items.find((x: any) => x.id === "noodles")).quantity + 7,
  );
  assert.equal(i.batches.find((x: any) => x.id === newId).location, "Upstairs");
  assert.equal(final.history.length, before.history.length + 7);
  console.log(
    "PASS membership, concurrency, idempotency and history",
    final.revision,
  );
}
run()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
