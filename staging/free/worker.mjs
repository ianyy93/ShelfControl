import { createRemoteJWKSet, jwtVerify } from "jose";
import { handle, Forbidden, Conflict } from "../core";
import { database } from "./database.mjs";
import { settings } from "../host/config";
const keys = createRemoteJWKSet(
  new URL(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
  ),
  { cacheMaxAge: 300000, timeoutDuration: 5000 },
);
export const securityHeaders = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
};
class LookupUnavailable extends Error {}
export async function authenticate(token, cfg, fetchImpl = fetch) {
  const { payload: p } = await jwtVerify(token, keys, {
    algorithms: ["RS256"],
    audience: cfg.project,
    issuer: "https://securetoken.google.com/" + cfg.project,
    requiredClaims: ["exp", "iat", "sub", "auth_time"],
  });
  const now = Math.floor(Date.now() / 1000);
  if (
    !cfg.users.includes(p.sub) ||
    p.aud !== cfg.project ||
    p.firebase?.sign_in_provider !== "google.com" ||
    p.email_verified !== true ||
    ![p.iat, p.auth_time].every(Number.isSafeInteger) ||
    p.iat > now ||
    p.auth_time > now ||
    p.firebase.tenant
  )
    throw new Forbidden();
  const lookupKey = cfg.lookupKey ?? cfg.webKey;
  const signal = AbortSignal.timeout(5000);
  const unavailable = (e) =>
    new LookupUnavailable(
      signal.aborted || e?.name === "TimeoutError"
        ? "lookup-timeout"
        : "lookup-network",
    );
  const res = await fetchImpl(
    "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" +
      lookupKey,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: token }),
      signal,
      // workerd rejects redirect "error" before dispatch. Never follow a redirect.
      redirect: "manual",
    },
  ).catch((e) => {
    throw unavailable(e);
  });
  if (res.status === 429) throw new LookupUnavailable("lookup-429");
  if (res.status >= 500) throw new LookupUnavailable("lookup-5xx");
  if (!res.ok) throw new Forbidden();
  const data = await res.json().catch((e) => {
    if (e instanceof SyntaxError) throw new Forbidden();
    throw unavailable(e);
  });
  if (!Array.isArray(data?.users) || data.users.length !== 1)
    throw new Forbidden();
  const user = data.users[0];
  const validSince =
    typeof user?.validSince === "string" && /^\d+$/.test(user.validSince)
      ? Number(user.validSince)
      : NaN;
  if (
    user?.localId !== p.sub ||
    user.disabled ||
    user.emailVerified !== true ||
    !Number.isSafeInteger(validSince) ||
    validSince > p.auth_time
  )
    throw new Forbidden();
  return p.sub;
}
export function gateway(verify) {
  let minute = 0,
    total = 0;
  const counts = new Map();
  return {
    async fetch(req, env) {
      const deny = (status, reason = "") =>
        new Response(null, {
          status,
          headers: {
            ...securityHeaders,
            "Cache-Control": "no-store",
            ...(reason ? { "X-Shelf-Status": reason } : {}),
          },
        });
      const json = (data) =>
        Response.json(data, {
          headers: { ...securityHeaders, "Cache-Control": "private, no-store" },
        });
      try {
        const settingsEnv = {
          NODE_ENV: "production",
          SC_MODE: "isolated-staging",
          SC_PROJECT: env.SC_PROJECT,
          GOOGLE_CLOUD_PROJECT: env.SC_PROJECT,
          SC_USERS: env.SC_USERS,
          SC_WEB_KEY: env.SC_WEB_KEY,
          SC_ORIGIN: env.SC_ORIGIN,
        };
        if (env.SC_LOOKUP_KEY !== undefined)
          settingsEnv.SC_LOOKUP_KEY = env.SC_LOOKUP_KEY;
        const cfg = settings(settingsEnv);
        const url = new URL(req.url);
        if (
          url.origin !== cfg.origin ||
          env.SC_GEMINI_KEY ||
          env.SC_MODEL ||
          env.GEMINI_API_KEY
        )
          return deny(403);
        if (url.pathname === "/config.json") {
          if (req.method !== "GET" && req.method !== "HEAD") return deny(405);
          if (req.method === "HEAD")
            return new Response(null, {
              headers: {
                ...securityHeaders,
                "Content-Type": "application/json",
                "Cache-Control": "private,no-store",
              },
            });
          return json({
            projectId: cfg.project,
            authDomain: cfg.project + ".firebaseapp.com",
            apiKey: cfg.webKey,
            scan: false,
          });
        }
        if (url.pathname !== "/api/household") return deny(404);
        const h = req.headers,
          auth = h.get("Authorization");
        if (
          req.method !== "POST" ||
          h.get("Origin") !== cfg.origin ||
          h.get("Content-Type") !== "application/json" ||
          !auth?.startsWith("Bearer ")
        )
          return deny(403);
        if (
          Number(h.get("Content-Length")) > 800000 ||
          h.has("Content-Encoding")
        )
          return deny(413);
        const windowId = Math.floor(Date.now() / 60000);
        if (windowId !== minute) {
          minute = windowId;
          counts.clear();
          total = 0;
        }
        if (++total > 180) return deny(429);
        const uid = await verify(auth.slice(7), cfg).catch((e) => {
          if (e instanceof LookupUnavailable) throw e;
          if (e?.code === "ERR_JWKS_TIMEOUT")
            throw new LookupUnavailable("jwks-timeout");
          return null;
        });
        if (typeof uid !== "string" || !cfg.users.includes(uid))
          return deny(403);
        const used = (counts.get(uid) || 0) + 1;
        counts.set(uid, used);
        if (used > 60) return deny(429);
        if (!req.body) return deny(400);
        let bytes = new Uint8Array(
          Math.min(
            800000,
            Math.max(4096, Number(h.get("Content-Length")) || 0),
          ),
        );
        let n = 0;
        for await (const part of req.body) {
          if (n + part.length > 800000) return deny(413);
          if (n + part.length > bytes.length) {
            const next = new Uint8Array(
              Math.min(800000, Math.max(bytes.length * 2, n + part.length)),
            );
            next.set(bytes);
            bytes = next;
          }
          bytes.set(part, n);
          n += part.length;
        }
        const body = JSON.parse(new TextDecoder().decode(bytes.subarray(0, n)));
        if (n > 200000 && body?.command?.kind !== "transfer") return deny(413);
        if (!body || typeof body.action !== "string" || Array.isArray(body))
          return deny(400);
        if (body.action === "lists") {
          const rows = await env.DB.prepare(
            "SELECT substr(path,7) id,json_extract(value,'$.name') name FROM docs INDEXED BY households WHERE path GLOB 'lists/*' AND path NOT GLOB 'lists/*/*' AND EXISTS(SELECT 1 FROM json_each(docs.value,'$.members') WHERE value=?) ORDER BY docs.rowid DESC LIMIT 20",
          )
            .bind(uid)
            .all();
          return json(rows.results);
        }
        // Request-local only. Return the exact validated/committed JSON.
        const encoded = new WeakMap();
        const result = await handle(
          database(env.DB),
          uid,
          h.get("X-Household") || "",
          body,
          encoded,
        );
        const parts = encoded.get(result);
        if (parts)
          return new Response(new Blob(parts), {
            headers: {
              ...securityHeaders,
              "Content-Type": "application/json",
              "Cache-Control": "private, no-store",
            },
          });
        return json(result);
      } catch (e) {
        if (e instanceof LookupUnavailable) return deny(503, e.message);
        if (/D1_|quota|no such table|SQLITE_/i.test(String(e?.message || "")))
          return deny(503, "d1");
        return deny(
          e instanceof Forbidden ? 403 : e instanceof Conflict ? 409 : 400,
        );
      }
    },
  };
}
export default gateway(authenticate);
