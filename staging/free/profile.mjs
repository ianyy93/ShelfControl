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
const payload = {
  format: "shelfcontrol-current",
  version: 1,
  state: {
    revision: 8,
    plannedMeals: 1,
    plannedSoups: 0,
    nextShop: "2027-01-01",
    history: Array.from(
      { length: process.env.GROW === "1" ? 2000 : 0 },
      (_, i) => ({
        id: "history-" + i,
        date: "2026-12-01",
        description:
          "Synthetic physical count · demo item " + i + " · freezer 3 → 2 pcs",
      }),
    ),
    purchases: [],
    items: Array.from({ length: 205 }, (_, j) => ({
      name: "Pilot " + String(j + 1).padStart(3, "0"),
      id: "i" + j,
      category: "Other",
      unit: "pcs",
      policy: "manual",
      shopping: 0,
      reserve: 0,
      notes: "Synthetic test data. ".repeat(40),
      batches: [
        {
          id: "b" + j,
          label: "Demo batch " + String(j + 1).padStart(3, "0"),
          location: j < 100 ? "Pantry" : j < 200 ? "Freezer" : "Unassigned",
          quantity: j === 0 ? null : j === 204 ? 0 : 2,
          expires: "2029-01-01",
          tags: [],
          retail: { brand: "Trial", size: 75, unit: "g" },
        },
      ],
    })),
  },
};
import { createHash } from "node:crypto";
const digest = createHash("sha256")
  .update(JSON.stringify(payload))
  .digest("hex");
const file = { ...payload, digest };
const fixture = await build({
  stdin: {
    contents: `
// Fixture handler is bundled in memory only.
import {gateway} from "./worker.mjs"
import {inspect,pack} from "../../src/v2/portable"
import {Buffer} from "node:buffer"
import {createHash} from "node:crypto"
const app=gateway(async uid=>uid)
let data,text,base
export default {async fetch(req,env){
const mode=new URL(req.url).pathname.slice(1)
if(mode==="api/household")return app.fetch(req,env)
if(mode==="init"){data=await req.json();text=JSON.stringify(data);base=Buffer.from(text).toString("base64")}
let a
for(let j=0;j<10;j++){
if(mode==="decode")a=JSON.parse(Buffer.from(base,"base64").toString())
if(mode==="encode")a=Buffer.from(JSON.stringify(data)).toString("base64")
if(mode==="clone")a=structuredClone(data)
if(mode==="stringify")a=JSON.stringify(data)
if(mode==="digest")a=createHash("sha256").update(JSON.stringify(data)).digest("hex")
if(mode==="inspect")a=await inspect(data)
if(mode==="pack")a=await pack(data.state)
}
return new Response(typeof a)
}}`,
    resolveDir: "staging/free",
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  external: ["node:*"],
});
const mf = new Miniflare({ ...opts, script: fixture.outputFiles[0].text });
try {
  const db = await mf.getD1Database("DB");
  await db.exec(readFileSync("staging/free/schema.sql", "utf8").trim());
  const read = (p) => readFileSync(p, "utf8").trim();
  const pid = (await import("node:child_process"))
    .execFileSync("pgrep", ["-P", String(process.pid), "workerd"])
    .toString()
    .trim();
  assert(pid);
  const cpu = () =>
    Number(read("/proc/" + pid + "/schedstat").split(" ")[0]) / 1e6;
  let house = "",
    revision = 0;
  const stats = {};
  async function run(name, body = {}, mode = "api/household") {
    const input = JSON.stringify(body),
      t = cpu();
    const r = await mf.dispatchFetch(origin + "/" + mode, {
      method: "POST",
      headers: {
        Origin: origin,
        Authorization: "Bearer tester1",
        "Content-Type": "application/json",
        "X-Household": house,
      },
      body: input,
    });
    const raw = await r.text(),
      ms = cpu() - t;
    assert.equal(r.status, 200, name);
    (stats[name] ??= []).push(ms / (mode === "api/household" ? 1 : 10));
    if (mode === "api/household") return JSON.parse(raw);
  }
  async function commit(name, command) {
    const result = await run(name, {
      action: "commit",
      command,
      key: crypto.randomUUID(),
      revision,
    });
    assert.equal(result.revision, ++revision);
  }
  console.log("bytes", Buffer.byteLength(JSON.stringify(file)));
  for (let i = 0; i < 7; i++) {
    house = (
      await run("create", {
        action: "create",
        key: crypto.randomUUID(),
        name: "Test",
      })
    ).house;
    revision = 0;
    await commit("transfer", {
      kind: "transfer",
      confirmHouse: house,
      confirmDigest: digest,
      file,
    });
    await run("read", { action: "read" });
    await run("poll", { action: "read", since: revision });
    await commit("count", {
      kind: "physical",
      revision,
      item: "i0",
      batch: "b0",
      quantity: 3,
    });
    await commit("consume", {
      kind: "batch",
      item: "i1",
      batch: "b1",
      op: { kind: "consume", quantity: 1 },
    });
    await commit("edit", {
      kind: "settings",
      item: "i2",
      fields: {
        name: "Pilot 003",
        category: "Other",
        unit: "pcs",
        shopping: 1,
        policy: "manual",
        reserve: 0,
      },
    });
  }
  await run("init", file, "init");
  for (const mode of [
    "decode",
    "encode",
    "clone",
    "stringify",
    "digest",
    "inspect",
    "pack",
  ])
    for (let j = 0; j < 5; j++) await run(mode, {}, mode);
  console.log(
    "Linux workerd main thread including local D1, ms: first, warm upper median",
  );
  for (const [key, [cold, ...times]] of Object.entries(stats))
    if (times.length)
      console.log(
        key,
        cold.toFixed(2),
        times.sort((a, b) => a - b)[Math.floor(times.length / 2)].toFixed(2),
      );
} finally {
  await mf.dispose();
}
