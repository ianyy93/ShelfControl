import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
const dir = process.argv[2] || "dist/hosted",
  origin = "https://stage-test.example.invalid";
for (const file of readdirSync(dir + "/assets").filter((n) =>
  n.endsWith(".js"),
))
  assert.doesNotMatch(
    readFileSync(dir + "/assets/" + file, "utf8"),
    /demo-shelfcontrol|Enter as alice|demo-only|SC_LOOKUP_KEY/,
  );
if (dir === "dist/free/assets") {
  const hdrs = readFileSync(dir + "/_headers", "utf8");
  for (const required of [
    "Cross-Origin-Opener-Policy: same-origin-allow-popups",
    "X-Frame-Options: DENY",
    "X-Content-Type-Options: nosniff",
    "Referrer-Policy: strict-origin-when-cross-origin",
    "Cache-Control: no-store",
  ])
    assert(hdrs.includes(required), "missing header rule: " + required);
}
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  for (const projectId of ["demo-shelfcontrol", "sc-stage-fixture"]) {
    const p = await b.newPage({
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
    });
    p.setDefaultTimeout(8000);
    let referrer;
    await p.route("**/*", (r) => {
      const u = new URL(r.request().url());
      if (u.origin === "https://lookup.example.invalid") {
        referrer = r.request().headers().referer;
        return r.fulfill({
          headers: { "Access-Control-Allow-Origin": origin },
          body: "ok",
        });
      }
      if (u.origin !== origin) return r.abort();
      if (u.pathname === "/config.json")
        return r.fulfill({
          json: {
            projectId,
            apiKey: "AIza" + "x".repeat(35),
            authDomain: projectId + ".firebaseapp.com",
            scan: false,
          },
        });
      return r.fulfill({
        headers:
          dir === "dist/free/assets"
            ? {
                "Referrer-Policy": readFileSync(
                  dir + "/_headers",
                  "utf8",
                ).match(/Referrer-Policy: (.*)/)[1],
              }
            : {},
        path: dir + (u.pathname === "/" ? "/index.html" : u.pathname),
      });
    });
    await p.goto(origin);
    await p
      .getByText(
        projectId.startsWith("demo")
          ? "Staging configuration unavailable"
          : "Sign in with Google",
      )
      .waitFor();
    assert.equal(await p.getByText(/Enter as|Reset sample/).count(), 0);
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (dir === "dist/free/assets") {
      await p.evaluate(async () => {
        await fetch("https://lookup.example.invalid/test");
      });
      assert.equal(referrer, origin + "/");
    }
    await p.close();
  }
  console.log("PASS hosted browser entry and demo project denial");
} finally {
  await b.close();
}
