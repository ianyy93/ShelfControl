import { createServer } from "node:http";
import { auth, handle, Forbidden, Conflict } from "./store";
import assert from "node:assert/strict";
import { mockReceipt } from "./fixture";
createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  try {
    if (
      req.method !== "POST" ||
      !req.headers.authorization?.startsWith("Bearer ")
    )
      throw new Forbidden();
    const { uid } = await auth
      .verifyIdToken(req.headers.authorization.slice(7), true)
      .catch(() => {
        throw new Forbidden();
      });
    const house = String(req.headers["x-household"] || "");
    const scan = req.url === "/api/receipt/scan";
    assert(scan || req.url === "/api/household");
    let size = 0;
    const chunks = [];
    for await (const part of req) {
      size += part.length;
      assert(size <= (scan ? 8100000 : 200000));
      chunks.push(part);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString());
    if (scan) {
      await handle(uid, house, { action: "authorize" });
      res.end(JSON.stringify(mockReceipt(body)));
    } else res.end(JSON.stringify(await handle(uid, house, body)));
  } catch (e) {
    res.statusCode =
      e instanceof Forbidden ? 403 : e instanceof Conflict ? 409 : 400;
    res.end(
      JSON.stringify({
        error:
          res.statusCode === 403
            ? "Access denied"
            : res.statusCode === 409
              ? "Review the latest household state"
              : "Invalid command or unavailable household",
      }),
    );
  }
}).listen(8788, "127.0.0.1");
