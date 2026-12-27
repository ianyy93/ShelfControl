// Local only. Substitute decoded tokens at the Admin boundary, never in the hosted entry.
import assert from "node:assert/strict";
import { request } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import type { DecodedIdToken } from "firebase-admin/auth";
import { db } from "./store";
import { gateway } from "./host/server";
import { settings } from "./host/config";
async function check() {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:8080");
  assert.equal(Reflect.get(db, "projectId"), "demo-shelfcontrol");
  const origin = "https://stage-test.example.invalid",
    project = "sc-stage-fixture";
  const cfg = settings({
    NODE_ENV: "production",
    SC_MODE: "isolated-staging",
    SC_PROJECT: project,
    GOOGLE_CLOUD_PROJECT: project,
    SC_USERS: "tester1,tester2",
    SC_ORIGIN: origin,
    SC_WEB_KEY: "AIza" + "x".repeat(35),
  });
  const auth = {
    async verifyIdToken(uid: string, revoked?: boolean) {
      assert(revoked);
      const now = Math.floor(Date.now() / 1000);
      return {
        uid,
        sub: uid,
        exp: now + 600,
        iat: now,
        auth_time: now,
        aud: project,
        iss: "https://securetoken.google.com/" + project,
        email_verified: true,
        firebase: { sign_in_provider: "google.com" },
      } as DecodedIdToken;
    },
  };
  const server = gateway(cfg, auth, db, "dist/hosted").listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert(address && typeof address === "object");
    let house = "";
    const call = (uid: string, body: object, status = 200) =>
      new Promise<any>((resolve, reject) => {
        const r = request(
          {
            host: "127.0.0.1",
            port: address.port,
            path: "/api/household",
            method: "POST",
            headers: {
              Host: new URL(origin).host,
              Origin: origin,
              "Content-Type": "application/json",
              Authorization: "Bearer " + uid,
              "X-Household": house,
            },
          },
          (res) => {
            let data = "";
            res.on("data", (x) => (data += x));
            res.on("end", () =>
              res.statusCode !== status
                ? reject(Error("Unexpected status " + res.statusCode))
                : resolve(status === 200 ? JSON.parse(data) : data),
            );
          },
        );
        r.on("error", reject);
        r.end(JSON.stringify(body));
      });
    const a = "tester1",
      b = "tester2",
      read = { action: "read" };
    house = (
      await call(a, {
        action: "create",
        key: crypto.randomUUID(),
        name: "Synthetic",
      })
    ).house;
    assert(
      (await call(a, { action: "lists" })).some(
        (x: { id: string }) => x.id === house,
      ),
    );
    assert.equal(await call(b, read, 403), "Forbidden");
    const { token } = await call(a, { action: "invite", target: b });
    await call(b, { action: "join", token });
    const command = {
      action: "commit",
      revision: 0,
      key: randomUUID(),
      command: {
        kind: "plan",
        plannedMeals: 3,
        plannedSoups: 1,
        nextShop: "2027-01-01",
      },
    };
    await Promise.all([call(a, command), call(a, command)]);
    assert.equal((await call(b, read)).revision, 1);
    await call(b, command, 409);
    await call(a, { action: "remove", target: b });
    await call(b, read, 403);
    console.log(
      "PASS hosted gateway with fixture identity and Firestore emulator",
    );
  } finally {
    server.close();
    await db.terminate();
  }
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
