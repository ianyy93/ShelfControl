import { Miniflare } from "miniflare";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const origin = "https://stage-test.example.invalid";
const opts = {
  compatibilityDate: "2026-06-01",
  compatibilityFlags: ["nodejs_compat"],
  modules: true,
  bindings: {
    SC_ORIGIN: origin,
    SC_PROJECT: "sc-stage-fixture",
    SC_USERS: "tester1,tester2",
    SC_WEB_KEY: "AIza" + "x".repeat(35),
  },
  d1Databases: ["DB"],
  outboundService: () => new Response(null, { status: 403 }),
};
let mf = new Miniflare({
  ...opts,
  script: readFileSync("dist/free/worker.mjs", "utf8"),
});
let house = "";
async function call(action, fields = {}, uid = "tester1", expected = 200) {
  const r = await mf.dispatchFetch(origin + "/api/household", {
    method: "POST",
    headers: {
      Origin: origin,
      Authorization: "Bearer " + uid,
      "Content-Type": "application/json",
      "X-Household": house,
    },
    body: JSON.stringify({ action, ...fields }),
  });
  assert.equal(r.status, expected, action + " " + r.status);
  if (expected === 200) return r.json();
}
try {
  assert.equal((await mf.dispatchFetch(origin + "/config.json")).status, 200);
  await call("create", { name: "No" }, "tester1", 403);
  console.log("PASS actual Worker boot and invalid token denial");
} finally {
  await mf.dispose();
}
const fixture = await build({
  stdin: {
    contents: `import {gateway} from "./worker.mjs";import {convertSnapshot} from "../core";import {database} from "./database.mjs";const test=gateway(async uid=>uid);export default {fetch(req,env){const url=new URL(req.url);if(url.pathname==="/test")return convertSnapshot(database(env.DB),"legacy",url.search.slice(1)).then(n=>Response.json(n));return test.fetch(req,env)}}`,
    resolveDir: "staging/free",
  },
  write: false,
  bundle: true,
  platform: "browser",
  format: "esm",
  external: ["node:*"],
});
mf = new Miniflare({ ...opts, script: fixture.outputFiles[0].text });
try {
  const db = await mf.getD1Database("DB");
  await db.exec(readFileSync("staging/free/schema.sql", "utf8").trim());
  await call("create", { name: "No" }, "outsider", 403);
  house = (await call("create", { name: "Kitchen" })).house;
  assert.equal((await call("lists"))[0].id, house);
  await call("read", {}, "tester2", 403);
  const { token } = await call("invite", { target: "tester2" });
  await call("join", { token }, "tester2");
  const plan = {
    key: "test",
    revision: 0,
    command: {
      kind: "plan",
      plannedMeals: 3,
      plannedSoups: 1,
      nextShop: "2027-01-01",
    },
  };
  const both = await Promise.all([call("commit", plan), call("commit", plan)]);
  assert.deepEqual(
    both.map((x) => x.revision),
    [1, 1],
  );
  await call("commit", { ...plan, key: "other" }, "tester2", 409);
  assert.deepEqual(await call("read", { since: 1 }), { unchanged: true });
  const state = await call("read", {}, "tester2");
  assert.equal(state.history.length, 1);
  const receipt = {
    id: "first",
    date: "2026-01-01",
    store: "Market",
    source: "manual",
    lines: [
      {
        id: "line",
        itemId: "carrot",
        name: "Carrots",
        category: "Vegetables",
        purchased: 0.6,
        purchaseUnit: "kg",
        unitPrice: 2.99,
        basis: 1,
        basisUnit: "kg",
        totalPrice: 1.79,
        inventoryUnit: "pcs",
        inventoryQuantity: 2,
        location: "Fridge",
        label: "Soup",
        tags: ["soup"],
      },
    ],
  };
  const purchase = {
    revision: 1,
    key: "buy",
    command: { kind: "purchase", receipt },
  };
  const bought = await call("commit", purchase);
  assert.equal(bought.items[0].batches[0].quantity, 2);
  const consume = {
    revision: 2,
    key: "eat",
    command: {
      kind: "batch",
      item: "carrot",
      batch: "line",
      op: { kind: "consume", quantity: 1 },
    },
  };
  await Promise.all([call("commit", consume), call("commit", consume)]);
  const after = await call("read", {}, "tester2");
  assert.equal(after.items[0].batches[0].quantity, 1);
  assert.equal(after.purchases[0].lines[0].purchaseUnit, "kg");
  console.log(
    "PASS weighted purchase, preserved basis and concurrent consumption replay",
  );
  await call("remove", { target: "tester2" });
  await call("read", {}, "tester2", 403);
  for (const [path, value] of [
    ["lists/legacy", { members: ["tester1"] }],
    [
      "lists/legacy/v2/current",
      { version: 2, active: true, revision: 1, state },
    ],
  ]) {
    await db
      .prepare("INSERT INTO docs VALUES(?,?)")
      .bind(path, JSON.stringify(value))
      .run();
  }
  house = "legacy";
  for (const mode of ["dry", "apply", "apply", "rollback", "resume"]) {
    assert.equal(
      (await mf.dispatchFetch(origin + "/test?" + mode)).status,
      200,
    );
    if (mode === "rollback") await call("read", {}, "tester1", 400);
  }
  assert.deepEqual(await call("read"), state);
  console.log(
    "PASS local D1 membership, replay race, stale rejection, revision polling, migration rollback",
  );
} finally {
  await mf.dispose();
}
