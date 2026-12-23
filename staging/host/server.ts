import express from "express";
import type { Auth } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";
import { Forbidden, Conflict, handle } from "../core";
import type { Settings } from "./config";
import { extract } from "./receipt";
export function gateway(
  cfg: Settings,
  auth: Pick<Auth, "verifyIdToken">,
  db: Firestore,
  assets: string,
) {
  const app = express();
  app.disable("x-powered-by");
  let bucket = 0,
    requests = 0,
    busy = 0;
  const quotas = new Map<string, number>();
  app.use((req, res, next) => {
    res.set({
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
    });
    if (req.headers.host !== new URL(cfg.origin).host)
      return res.sendStatus(403);
    next();
  });
  app.get("/config.json", (_, res) =>
    res.json({
      projectId: cfg.project,
      apiKey: cfg.webKey,
      authDomain: cfg.project + ".firebaseapp.com",
      scan: !!cfg.model,
    }),
  );
  app.post(
    ["/api/household", "/api/receipt/scan"],
    async (req, res, next) => {
      const minute = Math.floor(Date.now() / 60000);
      if (minute !== bucket) {
        quotas.clear();
        requests = 0;
        bucket = minute;
      }
      if (
        req.headers.origin !== cfg.origin ||
        !req.is("application/json") ||
        !req.headers.authorization?.startsWith("Bearer ")
      )
        return res.sendStatus(403);
      if (++requests > 180) return res.sendStatus(429);
      try {
        const token = await auth.verifyIdToken(
          req.headers.authorization.slice(7),
          true,
        );
        const now = Math.floor(Date.now() / 1000);
        if (
          ![token.iat, token.exp, token.auth_time].every(
            Number.isSafeInteger,
          ) ||
          !cfg.users.includes(token.uid) ||
          token.aud !== cfg.project ||
          token.iss !== "https://securetoken.google.com/" + cfg.project ||
          token.sub !== token.uid ||
          token.exp <= now ||
          token.iat > now ||
          token.auth_time > now ||
          !token.email_verified ||
          token.firebase.sign_in_provider !== "google.com"
        )
          throw new Forbidden();
        const scan = req.path.endsWith("/scan");
        const countKey = token.uid + ":" + scan,
          n = (quotas.get(countKey) || 0) + 1;
        quotas.set(countKey, n);
        if (n > (scan ? 3 : 60)) return res.sendStatus(429);
        if (scan && !cfg.model) return res.sendStatus(503);
        const list = req.get("X-Household") || "";
        if (scan) await handle(db, token.uid, list, { action: "authorize" });
        res.locals.uid = token.uid;
        express.json({ limit: scan ? 8100000 : 200000, inflate: false })(
          req,
          res,
          next,
        );
      } catch {
        return res.sendStatus(403);
      }
    },
    async (req, res) => {
      const uid = res.locals.uid,
        house = req.get("X-Household") || "";
      try {
        if (req.path.endsWith("/scan")) {
          if (busy >= 2) return res.sendStatus(429);
          busy++;
          try {
            const counter = db.doc(
              "scanBudget/" + new Date().toISOString().slice(0, 10),
            );
            await db.runTransaction(
              async (t) => {
                const used = (await t.get(counter)).get("used") || 0;
                if (used >= 10) throw new Forbidden();
                t.set(counter, { used: used + 1 });
              },
              { maxAttempts: 3 },
            );
            const receipt = await extract(req.body, cfg);
            await handle(db, uid, house, { action: "authorize" });
            return res.json(receipt);
          } finally {
            busy--;
          }
        }
        if (req.body?.action === "lists") {
          const rows = await db
            .collection("lists")
            .where("members", "array-contains", uid)
            .limit(20)
            .get();
          return res.json(
            rows.docs.map((d) => ({ id: d.id, name: d.get("name") })),
          );
        }
        return res.json(await handle(db, uid, house, req.body));
      } catch (e) {
        return res.sendStatus(
          e instanceof Forbidden ? 403 : e instanceof Conflict ? 409 : 400,
        );
      }
    },
  );
  app.use(express.static(assets, { dotfiles: "deny", cacheControl: false }));
  app.use(
    (
      _: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => res.sendStatus(400),
  );
  return app;
}
