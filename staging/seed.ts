// Hardwired demo project. This module has no production mode.
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { dryRun, today } from "../src/v2/domain";
import assert from "node:assert/strict";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
const projectId = "demo-shelfcontrol";
const app = initializeApp({ projectId });
const db = getFirestore(app),
  auth = getAuth(app);
const clean = (x: unknown) => JSON.parse(JSON.stringify(x));
const rows = [
  {
    id: "carrots",
    name: "Carrots",
    category: "vegetables",
    unit: "pcs",
    inventoryQuantity: 1,
    inventoryEntries: [
      {
        id: "bag1",
        quantity: 1,
        amount: 2,
        unit: "pcs",
        location: "Fridge",
        label: "Soup",
        tags: ["soup"],
      },
    ],
    priceHistory: [
      {
        date: "2026-01-01",
        store: "Demo",
        price: 1.79,
        quantity: 0.6,
        unitStr: "kg",
      },
    ],
    activityHistory: [{ type: "added", quantity: 2, date: "2026-01-01" }],
  },
  {
    id: "greens",
    name: "Market greens",
    category: "Produce",
    unit: "kg",
    inventoryQuantity: 2,
    inventoryEntries: [
      { id: "bags", quantity: 2, unit: "kg", location: "Fridge" },
    ],
  },
  {
    id: "dry",
    name: "Pantry mix",
    category: "Pantry",
    unit: "bag",
    inventoryQuantity: 3,
    unprocessedQuantity: 1,
  },
  {
    id: "noodles",
    name: "Instant noodles",
    category: "noodles",
    unit: "pack",
    inventoryQuantity: 0,
    shoppingQuantity: 4,
  },
];
async function seed() {
  for (const uid of ["alice", "bob", "carol"]) {
    try {
      await auth.getUser(uid);
    } catch (e: any) {
      if (e.code !== "auth/user-not-found") throw e;
      await auth.createUser({
        uid,
        email: uid + "@example.invalid",
        password: "demo-only",
      });
    }
  }
  for (const [id, members] of [
    ["shared", ["alice", "bob"]],
    ["private", ["carol"]],
  ] as const) {
    const list = db.doc("lists/" + id);
    if ((await list.get()).exists) continue;
    const batch = db.batch();
    batch.create(list, {
      name: id,
      ownerId: members[0],
      members,
      createdAt: new Date(),
    });
    for (const row of rows)
      batch.create(list.collection("items").doc(row.id), {
        shoppingQuantity: 0,
        notes: "",
        ...row,
        listId: id,
        creatorId: members[0],
        createdAt: new Date(),
      });
    await batch.commit();
  }
}
async function migrate(house: string, mode: string) {
  const list = db.doc("lists/" + house),
    head = list.collection("v2").doc("current"),
    backup = list.collection("backups").doc("v1");
  return db.runTransaction(async (tx) => {
    const old = await tx.get(head),
      archive = await tx.get(backup),
      source = await tx.get(list.collection("items"));
    const raw = source.docs.map((d) => ({ ...d.data(), id: d.id }));
    assert(raw.length && raw.every((r: any) => r.listId === house));
    const plan = dryRun(clean(raw));
    if (mode === "dry") return plan.review;
    if (mode === "rollback" || mode === "resume") {
      assert(archive.exists && old.exists);
      assert.deepEqual(clean(archive.get("rows")), clean(raw));
      tx.update(head, { active: mode === "resume" });
      return mode;
    }
    assert.equal(mode, "apply");
    if (old.exists) {
      assert(archive.exists);
      assert.deepEqual(clean(archive.get("rows")), clean(raw));
      return "unchanged";
    }
    assert(!archive.exists);
    const state = clean({
      revision: 0,
      items: plan.items,
      purchases: [],
      history: [],
      plannedMeals: 5,
      plannedSoups: 1,
      nextShop: today(),
    });
    assert(JSON.stringify(state).length < 500000);
    tx.create(backup, {
      rows: raw,
      metadata: (await tx.get(list)).data(),
      review: plan.review,
      version: 1,
    });
    tx.create(head, { state, active: true, revision: 0, version: 2 });
    return "created";
  });
}
async function main() {
  const command = process.argv[2] || "dry";
  if (command === "seed") await seed();
  for (const h of ["shared", "private"]) {
    const ref = db.doc("lists/" + h + "/v2/current");
    const before = await ref.get();
    assert.deepEqual(await migrate(h, "dry"), ["Pantry mix", "Market greens"]);
    assert.equal((await ref.get()).exists, before.exists);
    if (command === "seed") {
      console.log(h, await migrate(h, "apply"));
      assert.equal(await migrate(h, "apply"), "unchanged");
      const items = (await ref.get()).get("state.items");
      assert.equal(
        items.find((i: any) => i.id === "greens").batches[0].quantity,
        null,
      );
      assert.equal(
        items.find((i: any) => i.id === "carrots").legacy.priceHistory[0].price,
        1.79,
      );
    } else if (command === "verify-rollback") {
      assert(before.get("active"));
      await migrate(h, "rollback");
      const paused = await ref.get();
      assert.equal(paused.get("active"), false);
      assert.deepEqual(paused.get("state"), before.get("state"));
      assert.equal(await migrate(h, "apply"), "unchanged");
      assert.equal((await ref.get()).get("active"), false);
      await migrate(h, "resume");
      assert.deepEqual((await ref.get()).data(), before.data());
      console.log("PASS rollback, archive and resume", h);
    } else console.log(h, await migrate(h, command));
  }
}
main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
