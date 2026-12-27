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
  const head = await mf.dispatchFetch(origin + "/config.json", {
    method: "HEAD",
  });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  const cfgRes = await mf.dispatchFetch(origin + "/config.json");
  assert.equal(cfgRes.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(cfgRes.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(cfgRes.headers.get("X-Frame-Options"), "DENY");
  assert.equal(
    cfgRes.headers.get("Cross-Origin-Opener-Policy"),
    "same-origin-allow-popups",
  );
  assert.equal(
    (await mf.dispatchFetch(origin + "/config.json", { method: "POST" }))
      .status,
    405,
  );
  await call("create", { name: "No" }, "tester1", 403);
  const emptyRes = await mf.dispatchFetch(origin + "/api/household", {
    method: "POST",
    headers: {
      Origin: origin,
      Authorization: "Bearer tester1",
      "Content-Type": "application/json",
    },
  });
  assert.equal(emptyRes.status, 403);
  console.log(
    "PASS actual Worker boot, security headers, and invalid token denial",
  );
} finally {
  await mf.dispose();
}
const secretBlockedMf = new Miniflare({
  ...opts,
  bindings: { ...opts.bindings, GEMINI_API_KEY: "should-be-rejected" },
  script: readFileSync("dist/free/worker.mjs", "utf8"),
});
try {
  assert.equal(
    (await secretBlockedMf.dispatchFetch(origin + "/config.json")).status,
    403,
  );
  console.log("PASS GEMINI_API_KEY secret rejected fail-closed");
} finally {
  await secretBlockedMf.dispose();
}
const fixture = await build({
  stdin: {
    contents: `import {gateway} from "./worker.mjs";import {convertSnapshot} from "../core";import {database} from "./database.mjs";const test=gateway(async uid=>uid);export default {fetch(req,env){const url=new URL(req.url);if(url.pathname==="/test")return convertSnapshot(database(env.DB),"legacy",url.search.slice(1)).then(n=>Response.json(n));if(url.pathname==="/budget"){let prep=0,batches=0,maxWrites=0;const real=env.DB;const db={prepare:(q)=>{prep++;return real.prepare(q)},batch:(stmts)=>{batches++;maxWrites=Math.max(maxWrites,stmts.length);return real.batch(stmts)}};const nextReq=new Request(url.origin+"/api/household",req);return test.fetch(nextReq,{...env,DB:db}).then(async r=>{const txt=await r.text();return new Response(txt,{status:r.status,headers:{"X-D1-Prep":String(prep),"X-D1-Batch":String(batches),"X-D1-Max-Batch":String(maxWrites),"Content-Type":"application/json"}})})}return test.fetch(req,env)}}`,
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
  await call("lists", {}, "tester1", 503);
  await db.exec(readFileSync("staging/free/schema.sql", "utf8").trim());
  await call("create", { name: "No" }, "outsider", 403);
  const noBodyRes = await mf.dispatchFetch(origin + "/api/household", {
    method: "POST",
    headers: {
      Origin: origin,
      Authorization: "Bearer tester1",
      "Content-Type": "application/json",
    },
  });
  assert.equal(noBodyRes.status, 400);
  for (const body of ["null", "{", "[]", "{}", '{"action":123}']) {
    const r = await mf.dispatchFetch(origin + "/api/household", {
      method: "POST",
      headers: {
        Origin: origin,
        Authorization: "Bearer tester1",
        "Content-Type": "application/json",
      },
      body,
    });
    assert.equal(r.status, 400);
  }
  const intent = { name: "Kitchen", key: crypto.randomUUID() };
  const created = await Promise.all([
    call("create", intent),
    call("create", intent),
  ]);
  house = created[0].house;
  assert.equal(created[1].house, house);
  assert.equal((await call("lists")).length, 1);
  await call("create", { ...intent, name: "changed" }, "tester1", 409);
  await call("create", { name: "no key" }, "tester1", 400);
  assert.equal((await call("lists"))[0].id, house);
  await call("read", {}, "tester2", 403);
  const { token } = await call("invite", { target: "tester2" });
  await call("join", { token }, "tester2");
  const expiredInvite = await call("invite", { target: "outsider" });
  assert.ok(expiredInvite.token);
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
  // Canonical digest replay: reordered keys under the same key succeed as replay.
  const reordered = {
    key: "test",
    revision: 0,
    command: {
      nextShop: "2027-01-01",
      plannedSoups: 1,
      plannedMeals: 3,
      kind: "plan",
    },
  };
  assert.equal((await call("commit", reordered)).revision, 1);
  await call(
    "commit",
    { ...plan, command: { ...plan.command, plannedMeals: 4 } },
    "tester1",
    409,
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
    "PASS weighted purchase, preserved basis, canonical digest replay and concurrent consumption replay",
  );
  await call("remove", { target: "tester2" });
  await call("read", {}, "tester2", 403);
  // Invite expiry enforcement in D1.
  const freshInvite = await call("invite", { target: "tester2" });
  const prefix = "lists/" + house + "/invites/";
  const inviteRows = await db
    .prepare("SELECT path, value FROM docs WHERE substr(path, 1, ?) = ?")
    .bind(prefix.length, prefix)
    .all();
  for (const row of inviteRows.results) {
    const parsed = JSON.parse(row.value);
    if (parsed.uid === "tester2") {
      await db
        .prepare("UPDATE docs SET value=? WHERE path=?")
        .bind(
          JSON.stringify({ ...parsed, expires: Date.now() - 1000 }),
          row.path,
        )
        .run();
    }
  }
  await call("join", { token: freshInvite.token }, "tester2", 403);
  // Realistic 12-chunk (~753 KiB) household state & D1 Free query/mutation budget check.
  const bigState = {
    ...state,
    revision: 9,
    history: Array.from({ length: 6500 }, (_, i) => ({
      id: "h" + i,
      date: "2026-01-01",
      description:
        "Recorded weekly purchase and portioned prepared freezer batch #" + i,
    })),
  };
  const encoded = Buffer.from(JSON.stringify(bigState));
  const chunkCount = Math.ceil(encoded.length / 65536);
  assert(
    chunkCount >= 9 && chunkCount <= 12,
    "expected 9-12 chunks, got " + chunkCount,
  );
  await db
    .prepare("INSERT OR REPLACE INTO docs VALUES(?,?)")
    .bind(
      "lists/budget",
      JSON.stringify({
        name: "Budget",
        ownerId: "tester1",
        members: ["tester1"],
      }),
    )
    .run();
  await db
    .prepare("INSERT OR REPLACE INTO docs VALUES(?,?)")
    .bind(
      "lists/budget/sync/head",
      JSON.stringify({
        version: 3,
        revision: 9,
        count: chunkCount,
        active: true,
      }),
    )
    .run();
  for (let i = 0; i < chunkCount; i++) {
    await db
      .prepare("INSERT OR REPLACE INTO docs VALUES(?,?)")
      .bind(
        "lists/budget/chunks/" + i,
        JSON.stringify({
          bytes: encoded
            .subarray(i * 65536, (i + 1) * 65536)
            .toString("base64"),
        }),
      )
      .run();
  }
  const budgetCall = async (body, destination = "budget") => {
    const r = await mf.dispatchFetch(origin + "/budget", {
      method: "POST",
      headers: {
        Origin: origin,
        Authorization: "Bearer tester1",
        "Content-Type": "application/json",
        "X-Household": destination,
      },
      body: JSON.stringify(body),
    });
    assert.equal(r.status, 200);
    return {
      prep: Number(r.headers.get("X-D1-Prep")),
      batch: Number(r.headers.get("X-D1-Batch")),
      maxWrite: Number(r.headers.get("X-D1-Max-Batch")),
      json: await r.json(),
    };
  };
  const unchanged = await budgetCall({ action: "read", since: 9 });
  assert.deepEqual(unchanged.json, { unchanged: true });
  assert(unchanged.prep <= 5, "unchanged poll should skip chunk reads");
  const bigCommit = await budgetCall({
    action: "commit",
    revision: 9,
    key: "big-plan",
    command: {
      kind: "plan",
      plannedMeals: 6,
      plannedSoups: 2,
      nextShop: "2027-02-01",
    },
  });
  assert(
    bigCommit.prep <= 50,
    "exceeded D1 50-query invocation budget: " + bigCommit.prep,
  );
  assert(
    bigCommit.maxWrite >= chunkCount + 3 && bigCommit.maxWrite <= 17,
    "exceeded 16 doc writes + 1 epoch guard: " + bigCommit.maxWrite,
  );
  console.log("PASS multi-chunk D1 budget check", {
    bytes: encoded.length,
    chunks: chunkCount,
    unchangedQueries: unchanged.prep,
    commitQueries: bigCommit.prep,
    maxBatchStatements: bigCommit.maxWrite,
  });
  const race = {
    action: "commit",
    revision: 10,
    key: "race-budget",
    command: {
      kind: "plan",
      plannedMeals: 8,
      plannedSoups: 2,
      nextShop: "2027-02-01",
    },
  };
  const raced = await Promise.all([budgetCall(race), budgetCall(race)]);
  for (const r of raced) {
    assert.equal(r.json.revision, 11);
    assert(r.prep > 0 && r.prep <= 50);
    assert(r.maxWrite <= 17);
  }
  assert.equal(
    (await budgetCall({ action: "read" })).json.history.length,
    6502,
  );
  console.log(
    "PASS large concurrent replay",
    raced.map((r) => r.prep),
  );
  const target = {
    category: "Frozen Breakfast",
    mode: "meals",
    quantity: 5,
    unit: "pcs",
    rate: 0.5,
    except: [],
  };
  const goal = {
    action: "commit",
    revision: 11,
    key: "goal-budget",
    command: { kind: "target", target },
  };
  const savedGoal = await budgetCall(goal);
  assert(savedGoal.prep <= 50 && savedGoal.maxWrite <= 17);
  assert.equal((await budgetCall(goal)).json.revision, 12);
  const afterGoal = (await budgetCall({ action: "read" })).json;
  assert.deepEqual(afterGoal.targets, [target]);
  assert.equal(afterGoal.history.length, 6503);
  console.log(
    "PASS shared meal target persistence and replay under D1 budget",
    savedGoal.prep,
  );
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
  assert.notEqual(
    (await call("create", { ...intent, key: crypto.randomUUID() })).house,
    house,
  );
  assert.notEqual((await call("create", intent, "tester2")).house, house);
  console.log(
    "PASS parallel creation replay, owner isolation and same-name intent",
  );
  house = (await call("create", { name: "Transfer", key: crypto.randomUUID() }))
    .house;
  assert.equal((await call("lists"))[0].id, house);
  const invitation = await call("invite", { target: "tester2" });
  await call("join", { token: invitation.token }, "tester2");
  const payload = {
    format: "shelfcontrol-current",
    version: 1,
    state: {
      revision: 8,
      plannedMeals: 1,
      plannedSoups: 0,
      nextShop: "2027-01-01",
      history: [],
      purchases: [],
      items: Array.from({ length: 210 }, (_, j) => ({
        name: "Test " + j,
        id: "i" + j,
        category: "Other",
        unit: "pcs",
        policy: "manual",
        shopping: 0,
        reserve: 0,
        notes: "x".repeat(840),
        batches: [
          {
            id: "b" + j,
            label: "Trial",
            location: "Shelf",
            quantity: j ? 2 : null,
            expires: "2029-01-01",
            tags: [],
            retail: { brand: "Trial", size: 75, unit: "g" },
          },
        ],
      })),
    },
  };
  const digest = Buffer.from(
    await crypto.subtle.digest("SHA-256", Buffer.from(JSON.stringify(payload))),
  ).toString("hex");
  const transfer = {
    action: "commit",
    key: "setup",
    revision: 0,
    command: {
      kind: "transfer",
      confirmHouse: house,
      confirmDigest: digest,
      file: { ...payload, digest },
    },
  };
  await call("commit", transfer, "tester2", 403);
  await call(
    "commit",
    { ...transfer, command: { ...transfer.command, confirmHouse: "wrong" } },
    "tester1",
    400,
  );
  const damaged = structuredClone(transfer);
  damaged.command.file.state.items[0].batches[0].quantity = -1;
  await call("commit", damaged, "tester1", 400);
  assert.equal((await call("read")).revision, 0);
  const imported = await budgetCall(transfer, house);
  assert.deepEqual(imported.json.items, payload.state.items);
  console.log(
    "PASS transfer bytes, queries, max write",
    Buffer.byteLength(JSON.stringify(transfer)),
    imported.prep,
    imported.maxWrite,
  );
  assert.equal((await call("commit", transfer)).revision, 1);
  await call("commit", { ...transfer, key: "again" }, "tester1", 409);
  const count = {
    key: "count",
    revision: 1,
    command: {
      kind: "physical",
      quantity: 0,
      item: "i0",
      batch: "b0",
      revision: 1,
    },
  };
  await call("commit", count, "tester2");
  await call("commit", count, "tester2");
  assert.equal((await call("read")).items[0].batches[0].quantity, 0);
  await call("commit", { ...count, key: "stale" }, "tester1", 409);
  console.log(
    "PASS owner only, destination, shared count zero, stale and replay",
  );
  const found = {
    key: "found",
    revision: 2,
    command: {
      kind: "found",
      revision: 2,
      data: {
        item: "i0",
        unit: "pcs",
        location: "Freezer",
        label: "Extra",
        quantity: 2,
        retail: { brand: "Demo" },
      },
    },
  };
  await call("commit", found, "tester2");
  const replay = await call("commit", found, "tester2");
  assert.deepEqual(
    replay.items[0].batches.map((b) => b.quantity),
    [0, 2],
  );
  assert.equal(replay.purchases.length, 0);
  console.log("PASS found stock replay and verified zero");
  const editBudget = await budgetCall(
    {
      action: "commit",
      key: "edit23",
      revision: 3,
      command: {
        kind: "settings",
        item: "i0",
        fields: {
          name: "Test 0",
          category: "Other",
          unit: "pcs",
          shopping: 1,
          reserve: 0,
          policy: "manual",
        },
      },
    },
    house,
  );
  assert.equal(editBudget.json.items[0].shopping, 1);
  assert.deepEqual((await call("read")).items, editBudget.json.items);
  assert(editBudget.maxWrite <= 5);
  console.log(
    "PASS bounded edit queries and max statements",
    editBudget.prep,
    editBudget.maxWrite,
  );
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
    "PASS local D1 membership, invite expiry, replay race, stale rejection, revision polling, migration rollback",
  );
} finally {
  await mf.dispose();
}
