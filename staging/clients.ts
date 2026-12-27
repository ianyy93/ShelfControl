import assert from "node:assert/strict";
import { initializeApp } from "firebase/app";
import {
  GoogleAuthProvider,
  signInWithCredential,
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
import { household, request } from "../src/v2/repository";
import {
  editItem,
  targetEdit,
  changeBatch,
  recordPurchase,
  processStock,
  yieldReview,
  id,
  stock,
} from "../src/v2/domain";
import { sampleReceipt } from "../src/v2/sample";
const base = "http://127.0.0.1:8788";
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
    repo: household(db, "shared", name, "shared", base),
    call: (body: any) => request(db, "shared", body, base),
  };
}
async function run() {
  const googleApp = initializeApp(
    { projectId: "demo-shelfcontrol", apiKey: "demo-only" },
    "google-fixture",
  );
  const google = getAuth(googleApp);
  connectAuthEmulator(google, "http://127.0.0.1:9099", {
    disableWarnings: true,
  });
  const { user } = await signInWithCredential(
    google,
    GoogleAuthProvider.credential(
      JSON.stringify({
        sub: "demo-google",
        email: "example@example.invalid",
        email_verified: true,
      }),
    ),
  );
  assert.equal(user.providerData[0].providerId, "google.com");
  const isolated = getFirestore(googleApp);
  connectFirestoreEmulator(isolated, "127.0.0.1", 8080);
  await assert.rejects(request(isolated, "shared", { action: "read" }, base));
  const home = await request(
    isolated,
    "",
    { action: "create", key: crypto.randomUUID(), name: "Provider test" },
    base,
  );
  assert.equal(
    (await request(isolated, home.house, { action: "read" }, base)).revision,
    0,
  );
  console.log(
    "PASS synthetic Google provider credential and isolated household",
  );
  const [a, b, c] = await Promise.all(["alice", "bob", "carol"].map(client));
  const denied = (p: Promise<unknown>) =>
    assert.rejects(p, (e: any) => e.code === "permission-denied");
  await denied(getDoc(c.ref));
  await denied(updateDoc(c.ref, { revision: 99 }));
  await denied(updateDoc(doc(c.db, "lists/shared"), { members: ["carol"] }));
  await denied(getDoc(doc(a.db, "lists/shared/backups/v1")));
  await denied(updateDoc(a.ref, { revision: 99 }));
  const anonymous = await fetch(base + "/api/household", { method: "POST" });
  assert.equal(anonymous.status, 403);
  const before = await a.call({ action: "read" });
  await denied(getDoc(doc(a.db, "lists/shared/chunks/0")));
  const read = { action: "read" },
    invite = { action: "invite", target: "carol" };
  await assert.rejects(c.call(read));
  await assert.rejects(b.call(invite));
  const draft = await a.call({
    action: "draft",
    receipt: {
      id: id(),
      store: "Draft only",
      date: "2026-01-01",
      lines: [{ name: "Carrots", purchaseUnit: "kg", purchased: 1 }],
    },
  });
  assert.equal(draft.lines[0].inventoryQuantity, null);
  const cancelled = await a.call(invite);
  await a.call({ action: "cancel", target: "carol" });
  await assert.rejects(c.call({ action: "join", token: cancelled.token }));
  const { token } = await a.call(invite);
  await assert.rejects(b.call({ action: "join", token }));
  await c.call({ action: "join", token });
  assert.equal((await c.call(read)).revision, before.revision);
  await a.call({ action: "remove", target: "carol" });
  await assert.rejects(c.call(read));
  await assert.rejects(c.call({ action: "join", token }));
  await denied(getDoc(doc(c.db, "lists/shared/sync/head")));
  await assert.rejects(a.call({ action: "leave" }));
  const bad = (command: any) =>
    a.call({ action: "commit", revision: before.revision, key: id(), command });
  await assert.rejects(bad({ kind: "replace", state: before }));
  await assert.rejects(
    bad({
      kind: "purchase",
      receipt: {
        ...sampleReceipt,
        lines: [{ ...sampleReceipt.lines[0], inventoryQuantity: -1 }],
      },
    }),
  );
  await assert.rejects(
    bad({
      kind: "batch",
      item: "carrots",
      batch: "bag1",
      op: { kind: "consume", quantity: -1 },
    }),
  );
  await assert.rejects(
    bad({
      kind: "process",
      source: "carrots",
      batch: "bag1",
      target: "carrots",
      used: 1,
      waste: 0,
      outputs: [{ quantity: 50, label: "fake", location: "box" }],
    }),
  );
  assert.equal((await a.call(read)).revision, before.revision);
  const op = id(),
    inc = editItem("noodles", "List", (i) => i.shopping++);
  await Promise.all([a.repo.commit(op, inc), b.repo.commit(id(), inc)]);
  const s = await a.repo.commit(op, inc);
  await assert.rejects(
    a.call({
      action: "commit",
      key: op,
      revision: s.revision,
      command: { kind: "plan" },
    }),
  );
  assert.equal(s.revision, before.revision + 2);
  assert.equal(
    s.items.find((i) => i.id === "noodles")!.shopping,
    before.items.find((i: any) => i.id === "noodles").shopping + 2,
  );
  const order = {
    ...sampleReceipt,
    source: "manual" as const,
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
  const final = await b.call({ action: "read" }),
    i = final.items.find((x: any) => x.id === "noodles");
  assert.equal(final.revision, before.revision + 7);
  assert.equal(
    stock(i).quantity,
    stock(before.items.find((x: any) => x.id === "noodles")).quantity + 7,
  );
  assert.equal(i.batches.find((x: any) => x.id === newId).location, "Upstairs");
  assert.equal(final.history.length, before.history.length + 7);
  const target = {
    category: "Breakfast",
    mode: "meals",
    quantity: 3,
    unit: "pcs",
    rate: 0.5,
    except: [],
  } as const;
  const nextTarget = {
    ...target,
    except: [] as string[],
    quantity: final.revision % 2 ? 3 : 4,
  };
  const previous = final.targets?.find((t: any) => t.category === "Breakfast");
  if (previous?.quantity === nextTarget.quantity) nextTarget.quantity += 1;
  await a.repo.commit(id(), targetEdit(nextTarget));
  const updated = await b.call(read);
  assert.deepEqual(updated.targets.at(-1), nextTarget);
  await b.repo.commit(
    id(),
    editItem(i.id, "Change prep", (x) => {
      x.prep = x.prep === null ? x.id : null;
    }),
  );
  const synced = await a.call(read);
  assert.equal(
    synced.items.find((x: any) => x.id === i.id).prep,
    i.prep === null ? i.id : null,
  );
  const raw = id(),
    line = id();
  const purchased = await a.repo.commit(id(), (v) =>
    recordPurchase(v, {
      ...order,
      store: id(),
      id: id(),
      lines: [
        {
          ...sampleReceipt.lines[0],
          id: line,
          itemId: raw,
          name: "Bulk carrots " + raw,
          purchased: 120,
          purchaseUnit: "kg",
          inventoryQuantity: 120,
          inventoryUnit: "kg",
          pending: "carrots",
        },
      ],
    }),
  );
  const outputs = [{ quantity: 600, label: "Counted", location: "Cold" }];
  const process = {
    kind: "process",
    source: raw,
    batch: line,
    target: "carrots",
    used: 120,
    waste: 0,
    outputs,
  };
  const verified = yieldReview(
    purchased,
    raw,
    line,
    "carrots",
    120,
    0,
    outputs,
  )!.proof;
  for (const cmd of [process, { ...process, verified, used: 119 }])
    await assert.rejects(
      b.call({
        action: "commit",
        revision: purchased.revision,
        key: id(),
        command: cmd,
      }),
    );
  const done = await b.repo.commit(id(), (v) =>
    processStock(
      v,
      purchased.revision,
      raw,
      line,
      "carrots",
      120,
      0,
      outputs,
      verified,
    ),
  );
  assert.equal(done.revision, purchased.revision + 1);
  assert.equal((await a.call(read)).events.at(-1).verifiedYield, true);
  console.log(
    "PASS two clients rejected missing/edited yield and synced 600 verified pieces",
  );
  console.log("PASS shared target and prep preference sync");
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
