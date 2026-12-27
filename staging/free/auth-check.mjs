import { Miniflare } from "miniflare";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const origin = "https://stage-test.example.invalid",
  project = "sc-stage-fixture";
const pair = await generateKeyPair("RS256");
const jwks = {
  keys: [{ ...(await exportJWK(pair.publicKey)), kid: "test", alg: "RS256" }],
};
const now = Math.floor(Date.now() / 1000);
const token = await new SignJWT({
  aud: project,
  iss: "https://securetoken.google.com/" + project,
  sub: "tester1",
  iat: now - 5,
  exp: now + 600,
  auth_time: now - 20,
  email_verified: true,
  firebase: { sign_in_provider: "google.com" },
})
  .setProtectedHeader({ alg: "RS256", kid: "test" })
  .sign(pair.privateKey);
let status = 200,
  calls = 0,
  revoked = false;
const mf = new Miniflare({
  compatibilityDate: "2026-06-01",
  compatibilityFlags: ["nodejs_compat"],
  modules: true,
  script: readFileSync("dist/free/worker.mjs", "utf8"),
  bindings: {
    SC_ORIGIN: origin,
    SC_PROJECT: project,
    SC_USERS: "tester1",
    SC_WEB_KEY: "AIza" + "x".repeat(35),
    SC_LOOKUP_KEY: "AIza" + "y".repeat(35),
  },
  d1Databases: ["DB"],
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (u.hostname === "www.googleapis.com") return Response.json(jwks);
    if (
      u.hostname !== "identitytoolkit.googleapis.com" ||
      u.pathname !== "/v1/accounts:lookup"
    )
      return new Response(null, { status: 403 });
    calls++;
    if (status !== 200) return new Response("private upstream", { status });
    return Response.json({
      users: [
        {
          emailVerified: true,
          localId: "tester1",
          validSince: String(now - (revoked ? 0 : 60)),
        },
      ],
    });
  },
});
const lists = () =>
  mf.dispatchFetch(origin + "/api/household", {
    method: "POST",
    headers: {
      Origin: origin,
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ action: "lists" }),
  });
try {
  const db = await mf.getD1Database("DB");
  await db.exec(readFileSync("staging/free/schema.sql", "utf8").trim());
  const res = await lists();
  console.log("lists status", res.status, "lookup calls", calls);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), []);
  revoked = true;
  assert.equal((await lists()).status, 403);
  revoked = false;
  for (status of [403, 429, 500, 503]) {
    const failed = await lists();
    assert.equal(failed.status, status === 403 ? 403 : 503);
    assert.equal(
      failed.headers.get("X-Shelf-Status"),
      status === 403 ? null : status === 429 ? "lookup-429" : "lookup-5xx",
    );
    assert.equal(await failed.text(), "");
  }
  status = 200;
  await db.exec("ALTER TABLE docs RENAME TO hidden");
  const failed = await lists();
  assert.equal(failed.status, 503);
  assert.equal(failed.headers.get("X-Shelf-Status"), "d1");
  console.log("PASS bundled JWT, revocation, upstream and D1 errors");
} finally {
  await mf.dispose();
}
