import { chromium } from "playwright";
import assert from "node:assert/strict";
// Exercises Review.tsx resilience behaviors against the live local emulator UI:
// 1. Transient 503 during poll preserves unsaved purchase draft + shows banner.
// 2. Ambiguous 503 during consume reuses exact key/revision/command on retry.
// 3. 403 auth failure fails closed and clears household items from DOM.
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const p = await browser.newPage({
    viewport: { width: 375, height: 812 },
    isMobile: true,
    hasTouch: true,
  });
  p.setDefaultTimeout(12000);
  p.on("pageerror", console.error);
  await p.route("**/*", (r) =>
    ["localhost", "127.0.0.1"].includes(new URL(r.request().url()).hostname)
      ? r.continue()
      : r.abort(),
  );

  let mode = "normal";
  const commitBodies = [];
  await p.route("http://localhost:4181/api/household", async (route) => {
    const req = route.request();
    const body = JSON.parse(req.postData() || "{}");
    if (mode === "read503" && body.action === "read") {
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "transient" }),
      });
    }
    if (mode === "read403" && body.action === "read") {
      return route.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({ error: "denied" }),
      });
    }
    if (body.action === "commit") {
      commitBodies.push(body);
      if (mode === "commit503") {
        mode = "normal";
        const committed = await route.fetch();
        assert.equal(committed.status(), 200);
        return route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "uncertain" }),
        });
      }
    }
    return route.continue();
  });

  const click = (text) => p.getByText(text, { exact: true }).first().click();
  await p.goto("http://localhost:4181/");
  await p.getByText("Enter as alice").click();
  await p.getByLabel("Household", { exact: true }).selectOption("shared");
  await p.getByText("Shopping", { exact: true }).first().waitFor();

  // 1. Draft preservation on transient read error (via Inventory -> Record purchase).
  await click("Record purchase");
  await p.getByLabel("Store", { exact: true }).fill("Unsaved Draft Market");
  await p.getByLabel("Name", { exact: true }).fill("Draft noodles");

  const other = await browser.newPage();
  await other.route("**/*", (r) =>
    ["localhost", "127.0.0.1"].includes(new URL(r.request().url()).hostname)
      ? r.continue()
      : r.abort(),
  );
  await other.goto("http://localhost:4181/");
  await other.getByText("Enter as bob").click();
  await other.getByLabel("Household", { exact: true }).selectOption("shared");
  await other.locator(".meal-plan > summary").click();
  await other.getByText("Update plan").waitFor();
  mode = "read503";
  await other.getByText("Update plan").click();
  await p.getByText(/Sync paused/).waitFor();
  assert.equal(
    await p.getByLabel("Name", { exact: true }).inputValue(),
    "Draft noodles",
  );
  mode = "normal";
  await click("Retry sync");
  await p.getByText(/Sync paused/).waitFor({ state: "detached" });
  assert.equal(
    await p.getByLabel("Name", { exact: true }).inputValue(),
    "Draft noodles",
  );
  await other.close();
  mode = "read503";
  await p.getByLabel("Stock quantity (pcs)").fill("2");
  for (const box of await p.locator(".confirm-line input").all())
    await box.check();
  await click("Confirm purchase");
  await p.getByText(/Service limit or error|Connection/i).waitFor();
  assert.equal(
    await p.getByLabel("Store", { exact: true }).inputValue(),
    "Unsaved Draft Market",
  );
  assert.equal(await p.getByText("Retry same action").count(), 0);
  mode = "normal";

  const name = "Replay carrots " + Date.now();
  await p.getByLabel("Name", { exact: true }).fill(name);
  for (const box of await p.locator(".confirm-line input").all())
    await box.check();
  await click("Confirm purchase");
  await p.getByText(/Purchase recorded/).waitFor();
  // 2. Ambiguous 503 on consumption commit -> exact key/revision/command reuse.
  await click("Inventory");
  const carrots = p
    .locator("main > details")
    .filter({ has: p.locator("summary").filter({ hasText: name }) })
    .first();
  await carrots.locator(":scope > summary").click();
  await carrots.getByRole("button", { name: /^Use / }).first().waitFor();

  const beforeBodies = commitBodies.length;
  mode = "commit503";
  await carrots.getByRole("button", { name: /^Use / }).first().click();
  await p.getByText(/Outcome uncertain for:/).waitFor();
  assert.equal(commitBodies.length, beforeBodies + 1);

  // Attempting a different action while unresolved must be blocked.
  await click("Shopping");
  await p.locator(".meal-plan > summary").click();
  await p.locator("button").filter({ hasText: "Update plan" }).click();
  assert.equal(commitBodies.length, beforeBodies + 1);
  // Regardless of shopping UI, commitBodies must NOT grow from another action.
  const firstAttempt = commitBodies[beforeBodies];

  await p.getByRole("button", { name: "Retry same action" }).click();
  await p.getByText(/Outcome uncertain for:/).waitFor({ state: "detached" });
  assert.equal(commitBodies.length, beforeBodies + 2);
  assert.deepEqual(commitBodies[beforeBodies + 1], firstAttempt);
  console.log(
    "PASS draft preserved on transient error and exact ambiguous retry replay",
  );

  // 3. 403 auth failure fails closed and clears household UI.
  await click("Inventory");
  await carrots
    .locator(":scope > summary")
    .getByText("1 pcs", { exact: true })
    .waitFor();
  mode = "read403";
  await carrots.locator(":scope > summary").click();
  await carrots.getByRole("button", { name: /^Use / }).first().click();
  await p.getByText("Access denied").waitFor();
  assert.equal(await p.getByText(name).count(), 0);
  assert.equal(await p.getByLabel("Household", { exact: true }).count(), 1);
  assert.equal(
    await p.getByLabel("Household", { exact: true }).inputValue(),
    "",
  );
  mode = "normal";
  await click("Sign out");
  await click("Enter as alice");
  await p.getByLabel("Household", { exact: true }).selectOption("shared");
  await p.locator(".meal-plan > summary").waitFor();
  assert.equal(await p.getByText("Access denied").count(), 0);
  console.log("PASS remote sync draft recovery, 403 clear and fresh login");
} finally {
  await browser.close();
}
