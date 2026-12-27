import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { settings } from "../host/config";
import { authenticate, gateway } from "./worker.mjs";
import {
  household,
  request,
  statusHint,
  isAuthError,
  type RepoError,
} from "../../src/v2/repository";
import { householdDate, changeBatch, type State } from "../../src/v2/domain";

const webKey = "AIza" + "w".repeat(35);
const lookupKey = "AIza" + "s".repeat(35);
const project = "sc-stage-fixture";
const origin = "https://stage-test.example.invalid";
const baseEnv = {
  NODE_ENV: "production",
  SC_MODE: "isolated-staging",
  SC_PROJECT: project,
  GOOGLE_CLOUD_PROJECT: project,
  SC_WEB_KEY: webKey,
  SC_ORIGIN: origin,
  SC_USERS: "tester1,tester2",
};

let privateKey: CryptoKey;
let jwksPayload: { keys: object[] };

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  privateKey = pair.privateKey;
  const pub = await exportJWK(pair.publicKey);
  jwksPayload = {
    keys: [{ ...pub, kid: "test-kid-1", use: "sig", alg: "RS256" }],
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function signToken(overrides: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    sub: "tester1",
    aud: project,
    iss: "https://securetoken.google.com/" + project,
    iat: now - 30,
    auth_time: now - 30,
    exp: now + 3600,
    email_verified: true,
    firebase: { sign_in_provider: "google.com" },
    ...overrides,
  };
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid: "test-kid-1" })
    .sign(privateKey);
}

function stubJwks() {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("securetoken@system.gserviceaccount.com")) {
      return Response.json(jwksPayload);
    }
    throw new Error("Unexpected fetch: " + url);
  });
}

describe("SC_LOOKUP_KEY config & browser vs server API-key restrictions", () => {
  it("validates optional SC_LOOKUP_KEY strictly and defaults to SC_WEB_KEY", () => {
    expect(settings(baseEnv).lookupKey).toBe(webKey);
    expect(settings({ ...baseEnv, SC_LOOKUP_KEY: lookupKey }).lookupKey).toBe(
      lookupKey,
    );
    expect(() => settings({ ...baseEnv, SC_LOOKUP_KEY: "" })).toThrow();
    expect(() => settings({ ...baseEnv, SC_LOOKUP_KEY: "bad-key" })).toThrow();
  });

  it("never exposes SC_LOOKUP_KEY in /config.json", async () => {
    const worker = gateway(async () => "tester1");
    const res = await worker.fetch(new Request(origin + "/config.json"), {
      SC_PROJECT: project,
      SC_USERS: "tester1",
      SC_WEB_KEY: webKey,
      SC_LOOKUP_KEY: lookupKey,
      SC_ORIGIN: origin,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cross-Origin-Opener-Policy")).toBe(
      "same-origin-allow-popups",
    );
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
    expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    const cfg = await res.json();
    expect(cfg.apiKey).toBe(webKey);
    expect(JSON.stringify(cfg)).not.toContain(lookupKey);
  });

  it("uses SC_LOOKUP_KEY without sending a Referer header on server lookup", async () => {
    stubJwks();
    const cfg = settings({ ...baseEnv, SC_LOOKUP_KEY: lookupKey });
    const token = await signToken();
    const now = Math.floor(Date.now() / 1000);
    const lookup = vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.has("referer")).toBe(false);
      return Response.json({
        users: [
          {
            localId: "tester1",
            disabled: false,
            emailVerified: true,
            validSince: String(now - 60),
          },
        ],
      });
    });
    expect(await authenticate(token, cfg, lookup)).toBe("tester1");
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup.mock.calls[0][0]).toBe(
      "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" +
        lookupKey,
    );
  });

  it("fails closed when a browser referrer-restricted SC_WEB_KEY is blocked on server lookup", async () => {
    stubJwks();
    const cfg = settings(baseEnv);
    const token = await signToken();
    const blockedLookup = vi.fn(async (_url: string) =>
      Response.json(
        {
          error: {
            code: 403,
            message: "Requests from referer <empty> are blocked.",
          },
        },
        { status: 403 },
      ),
    );
    await expect(authenticate(token, cfg, blockedLookup)).rejects.toThrow();
    expect(blockedLookup.mock.calls[0][0]).toContain(webKey);
  });

  it("denies invalid claims and accounts:lookup revocation/mismatch/error states", async () => {
    stubJwks();
    const cfg = settings(baseEnv);
    const now = Math.floor(Date.now() / 1000);
    const goodToken = await signToken();
    const goodUser = {
      localId: "tester1",
      disabled: false,
      emailVerified: true,
      validSince: String(now - 60),
    };

    for (const badResponse of [
      () => Response.json({ users: [] }),
      () => Response.json({ users: [goodUser, goodUser] }),
      () => Response.json({ users: [{ ...goodUser, validSince: undefined }] }),
      () => Response.json({ users: [{ ...goodUser, validSince: "abc" }] }),
      () =>
        Response.json({
          users: [{ ...goodUser, validSince: "9".repeat(30) }],
        }),
      () =>
        Response.json({
          users: [{ ...goodUser, validSince: String(now + 10) }],
        }),
      () => Response.json({ users: [{ ...goodUser, disabled: true }] }),
      () => Response.json({ users: [{ ...goodUser, emailVerified: false }] }),
      () => Response.json({ users: [{ ...goodUser, localId: "tester2" }] }),
      () => new Response("upstream error", { status: 500 }),
      () => Promise.reject(new Error("timeout")),
    ]) {
      await expect(
        authenticate(goodToken, cfg, async () => badResponse()),
      ).rejects.toThrow();
    }

    const okLookup = async () => Response.json({ users: [goodUser] });
    for (const badClaims of [
      { sub: "outsider" },
      { aud: "other-project" },
      { iss: "https://securetoken.google.com/other-project" },
      { iat: now + 600 },
      { auth_time: now + 600 },
      { email_verified: false },
      { firebase: { sign_in_provider: "password" } },
      { firebase: { sign_in_provider: "google.com", tenant: "t1" } },
    ]) {
      await expect(
        authenticate(await signToken(badClaims), cfg, okLookup),
      ).rejects.toThrow();
    }
  });
});

vi.mock("firebase/auth", () => ({
  getAuth: () => ({
    currentUser: currentUserMock,
  }),
}));

let currentUserMock: { uid: string; getIdToken: () => Promise<string> } | null =
  null;

const makeState = (revision: number, qty = 5): State => ({
  revision,
  plannedMeals: 5,
  plannedSoups: 0,
  nextShop: "2027-01-01",
  purchases: [],
  history: [],
  items: [
    {
      id: "chops",
      name: "Pork chops",
      category: "Meat & Seafood",
      unit: "pcs",
      policy: "weekly",
      reserve: 0,
      shopping: 0,
      batches: [
        {
          id: "b1",
          quantity: qty,
          location: "Freezer",
          label: "Pack A",
          prepared: true,
          tags: [],
        },
      ],
    },
  ],
});

describe("repository error classification, replay safety, and polling", () => {
  const fakeDb = { app: {} } as never;
  it("uses Toronto day across time zones", () => {
    expect(householdDate(new Date("2026-02-01T16:01:00-08:00"))).toBe(
      "2026-02-01",
    );
    expect(householdDate(new Date("2026-02-02T08:01:00+08:00"))).toBe(
      "2026-02-01",
    );
  });
  it("pauses hidden polling and refreshes on visibility and reconnect", async () => {
    vi.useFakeTimers();
    const doc = Object.assign(new EventTarget(), { hidden: true }),
      win = new EventTarget();
    vi.stubGlobal("document", doc);
    vi.stubGlobal("window", win);
    currentUserMock = { uid: "tester1", getIdToken: async () => "tok" };
    const mock = vi.fn(async () => Response.json(makeState(1)));
    vi.stubGlobal("fetch", mock);
    const stop = household(
      fakeDb,
      "h",
      "tester1",
      "Kitchen",
      "",
      true,
    ).subscribe(vi.fn(), vi.fn());
    await vi.advanceTimersByTimeAsync(180000);
    expect(mock).not.toHaveBeenCalled();
    doc.hidden = false;
    doc.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(1);
    win.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(1);
    expect(mock).toHaveBeenCalledTimes(2);
    stop();
    win.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(60000);
    expect(mock).toHaveBeenCalledTimes(2);
  });
  it("fails closed when Firebase invalidates the user token", async () => {
    currentUserMock = {
      uid: "tester1",
      getIdToken: async () => {
        throw { code: "auth/user-token-expired" };
      },
    };
    await expect(
      household(fakeDb, "h", "tester1", "Kitchen").refresh!(),
    ).rejects.toMatchObject({ authError: true });
  });

  it.each(["lost", "truncated"])(
    "replays the exact command on %s commit response",
    async (mode) => {
      currentUserMock = { uid: "tester1", getIdToken: async () => "tok" };
      const calls: { body: Record<string, unknown> }[] = [];
      let commitAttempts = 0;
      vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body));
        calls.push({ body });
        if (body.action === "read") return Response.json(makeState(2, 5));
        commitAttempts++;
        if (commitAttempts === 1 && mode === "truncated")
          return new Response("{");
        if (commitAttempts === 1) throw new TypeError("network lost");
        return Response.json(makeState(3, 4));
      });
      const repo = household(fakeDb, "h1", "tester1", "Kitchen", "", true);
      const edit = (s: State) =>
        changeBatch(s, "chops", "b1", { kind: "consume", quantity: 1 });

      let caught: RepoError | undefined;
      try {
        await repo.commit("op-consume-1", edit);
      } catch (e) {
        caught = e as RepoError;
      }
      expect(caught?.ambiguous).toBe(true);
      expect(caught?.stage).toBe("commit");

      const res = await repo.retry!("op-consume-1");
      expect(res.revision).toBe(3);
      expect(calls.filter((c) => c.body.action === "read")).toHaveLength(1);
      const commits = calls.filter((c) => c.body.action === "commit");
      expect(commits).toHaveLength(2);
      expect(commits[1].body).toEqual(commits[0].body);
    },
  );

  it("refuses to mutate a consumption command during a 409 retry under the same operation key", async () => {
    currentUserMock = { uid: "tester1", getIdToken: async () => "tok" };
    let reads = 0;
    const commits: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      if (body.action === "read") {
        reads++;
        return Response.json(reads === 1 ? makeState(1, 5) : makeState(2, 4));
      }
      commits.push(body);
      return new Response(null, { status: 409 });
    });
    const repo = household(fakeDb, "h1", "tester1", "Kitchen", "", true);
    await expect(
      repo.commit("op-whole", (s) => {
        const qty = s.items[0].batches[0].quantity!;
        return changeBatch(s, "chops", "b1", {
          kind: "consume",
          quantity: qty,
        });
      }),
    ).rejects.toMatchObject({ status: 409, ambiguous: false });
    expect(commits).toHaveLength(1);
  });

  it("clears pending command cache and fails closed on 403", async () => {
    currentUserMock = { uid: "tester1", getIdToken: async () => "tok" };
    let phase = 0;
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      if (body.action === "read") return Response.json(makeState(1, 5));
      phase++;
      if (phase === 1) return new Response(null, { status: 503 });
      return new Response(null, { status: 403 });
    });
    const repo = household(fakeDb, "h1", "tester1", "Kitchen", "", true);
    await expect(
      repo.commit("op-auth", (s) =>
        changeBatch(s, "chops", "b1", { kind: "consume", quantity: 1 }),
      ),
    ).rejects.toMatchObject({ ambiguous: true });
    let err: RepoError | undefined;
    try {
      await repo.retry!("op-auth");
    } catch (e) {
      err = e as RepoError;
    }
    expect(isAuthError(err)).toBe(true);
    await expect(repo.retry!("op-auth")).rejects.toThrow(
      "No pending command found",
    );
  });

  it("reports transient poll failures via onSync, clears on recovery, and fails closed on 403", async () => {
    vi.useFakeTimers();
    currentUserMock = { uid: "tester1", getIdToken: async () => "tok" };
    const responses = [
      () => Response.json(makeState(1, 5)),
      () => new Response(null, { status: 503 }),
      () => Response.json({ unchanged: true }),
      () => new Response(null, { status: 403 }),
    ];
    let idx = 0;
    vi.stubGlobal("fetch", async () => responses[idx++]());

    const ok = vi.fn();
    const fail = vi.fn();
    const onSync = vi.fn();
    const repo = household(fakeDb, "h1", "tester1", "Kitchen", "", true);
    const stop = repo.subscribe(ok, fail, onSync);

    await vi.waitFor(() => expect(ok).toHaveBeenCalledTimes(1));
    expect(fail).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(60000);
    expect(onSync).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 503, ambiguous: true }),
    );
    expect(fail).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(120000);
    expect(onSync).toHaveBeenLastCalledWith(null);
    expect(fail).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(60000);
    expect(fail).toHaveBeenCalledWith(
      expect.objectContaining({ status: 403, authError: true }),
    );
    stop();
  });
});
it("reports only safe dependency hints and never follows account redirects", async () => {
  stubJwks();
  const token = await signToken();
  const req = () =>
    new Request(origin + "/api/household", {
      method: "POST",
      headers: {
        Origin: origin,
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: '{"action":"lists"}',
    });
  for (const reason of [
    "jwks-timeout",
    "lookup-network",
    "lookup-timeout",
    "redirect",
  ]) {
    const handler = gateway(async () => {
      if (reason === "jwks-timeout")
        throw Object.assign(Error("private"), { code: "ERR_JWKS_TIMEOUT" });
      return authenticate(
        token,
        settings(baseEnv),
        async (_url: string, init?: RequestInit) => {
          expect(init?.redirect).toBe("manual");
          if (reason === "redirect")
            return Response.redirect("https://other.invalid/");
          throw Object.assign(Error("private"), {
            name: reason === "lookup-timeout" ? "TimeoutError" : "TypeError",
          });
        },
      );
    });
    const r = await handler.fetch(req(), baseEnv);
    expect(r.status).toBe(reason === "redirect" ? 403 : 503);
    expect(r.headers.get("X-Shelf-Status")).toBe(
      reason === "redirect" ? null : reason,
    );
    expect(await r.text()).toBe("");
  }
  currentUserMock = { uid: "tester1", getIdToken: async () => token };
  for (const code of [
    "lookup-429",
    "lookup-5xx",
    "d1",
    "private upstream text",
  ]) {
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response(null, {
          status: 503,
          headers: { "X-Shelf-Status": code },
        }),
    );
    expect(
      await request({ app: {} } as never, "", { action: "lists" }).catch(
        statusHint,
      ),
    ).toBe(code.startsWith("private") ? "" : " (" + code + ")");
  }
});
it("preflights a hosted edit by revision, including auth, without another full download", async () => {
  currentUserMock = { uid: "tester1", getIdToken: async () => "tok" };
  const calls: any[] = [];
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    calls.push(body);
    if (body.action === "read")
      return Response.json(
        body.since === 2 ? { unchanged: true } : makeState(2, 5),
      );
    return Response.json(makeState(3, 4));
  });
  const repo = household(
    { app: {} } as never,
    "h",
    "tester1",
    "Kitchen",
    "",
    true,
  );
  let stop = () => {};
  await new Promise<void>((resolve, reject) => {
    stop = repo.subscribe(() => resolve(), reject);
  });
  try {
    await repo.commit("test", (s) =>
      changeBatch(s, "chops", "b1", { kind: "consume", quantity: 1 }),
    );
    expect(calls[1]).toEqual({ action: "read", since: 2 });
    expect(calls[2].revision).toBe(2);
  } finally {
    stop();
  }
});
