import { it, expect, vi } from "vitest";
import { settings } from "./config";
import { extract } from "./receipt";
import { gateway } from "./server";
import { readFileSync } from "node:fs";
import { request } from "node:http";
import { once } from "node:events";
import type { Firestore } from "firebase-admin/firestore";
const env = {
  NODE_ENV: "production",
  SC_MODE: "isolated-staging",
  SC_PROJECT: "sc-stage-fixture",
  GOOGLE_CLOUD_PROJECT: "sc-stage-fixture",
  SC_WEB_KEY: "AIza" + "x".repeat(35),
  SC_ORIGIN: "https://stage-test.example.invalid",
  SC_USERS: "tester",
};
const cfg = settings(env);
it("refuses local auth, ambient credentials, other projects and unapproved scans", () => {
  for (const overrides of [
    { SC_PROJECT: "demo-shelfcontrol" },
    { GOOGLE_CLOUD_PROJECT: "other" },
    { FIREBASE_AUTH_EMULATOR_HOST: "localhost" },
    { FIRESTORE_EMULATOR_HOST: "localhost" },
    { GOOGLE_APPLICATION_CREDENTIALS: "user" },
    { SC_ORIGIN: "http://localhost" },
    { SC_MODEL: "gemini-test", SC_GEMINI_KEY: "fixture" },
  ])
    expect(() => settings({ ...env, ...overrides })).toThrow();
});
it("uses revocation checks and denies invalid claims, unknown origins and excessive scans", async () => {
  const now = Math.floor(Date.now() / 1000);
  const token = {
    uid: "tester",
    sub: "tester",
    firebase: { sign_in_provider: "google.com" },
    email_verified: true,
    exp: now + 3600,
    iat: now - 1,
    auth_time: now - 10,
    iss: "https://securetoken.google.com/" + cfg.project,
    aud: cfg.project,
  };
  let claims = {};
  const verifyIdToken = vi.fn(async () => ({ ...token, ...claims }));
  const server = gateway(
    cfg,
    { verifyIdToken } as never,
    {} as Firestore,
    "dist/hosted",
  ).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error();
    const post = (origin = cfg.origin) =>
      new Promise<number>((resolve, reject) => {
        const r = request(
          {
            host: "127.0.0.1",
            port: addr.port,
            path: "/api/receipt/scan",
            method: "POST",
            headers: {
              Host: new URL(cfg.origin).host,
              Origin: origin,
              "Content-Type": "application/json",
              Authorization: "Bearer fixture",
            },
          },
          (res) => {
            res.resume();
            resolve(res.statusCode!);
          },
        );
        r.on("error", reject);
        r.end("{}");
      });
    expect(await post("https://other.invalid")).toBe(403);
    expect(verifyIdToken).not.toHaveBeenCalled();
    verifyIdToken.mockRejectedValueOnce(Error("revoked"));
    expect(await post()).toBe(403);
    expect(verifyIdToken).toHaveBeenCalledWith("fixture", true);
    for (claims of [
      { aud: "other" },
      { iss: "other" },
      { exp: now - 1 },
      { exp: undefined },
      { iat: now + 600 },
      { email_verified: false },
      { uid: "someone", sub: "someone" },
      { firebase: { sign_in_provider: "password" } },
    ])
      expect(await post()).toBe(403);
    claims = {};
    for (let i = 0; i < 3; i++) expect(await post()).toBe(503);
    expect(await post()).toBe(429);
  } finally {
    server.close();
  }
});
it("transcodes bounded photos and requires manual review of model output", async () => {
  const photo = {
    image: readFileSync("public/shelf-192.png").toString("base64"),
    mimeType: "image/png",
  };
  const enabled = { ...cfg, gemini: "fixture", model: "gemini-test" };
  const row = {
    name: "Carrot",
    category: "Vegetables",
    quantity: 0.6,
    unit: "kg",
    price: 1.79,
    priceUnit: "kg",
    unitPrice: 2.99,
  };
  const send = vi.fn(async (_url: unknown, _init?: RequestInit) =>
    Response.json({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  store: "Market",
                  dateBought: "2026-01-01",
                  items: [row],
                }),
              },
            ],
          },
        },
      ],
    }),
  );
  const result = await extract(photo, enabled, send);
  expect(result.items).toEqual([{ ...row, uncertain: true }]);
  expect(String(send.mock.calls[0][1]?.body)).toContain("image/jpeg");
  await expect(
    extract({ ...photo, mimeType: "image/jpeg" }, enabled, send),
  ).rejects.toThrow();
  await expect(
    extract(photo, enabled, async () => new Response("", { status: 429 })),
  ).rejects.toThrow();
  await expect(
    extract(photo, enabled, async () => Response.json({ candidates: [] })),
  ).rejects.toThrow();
});
