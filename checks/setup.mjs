import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
const url = "http://127.0.0.1:4193/ShelfControl.html";
for (const engine of [chromium, webkit]) {
  const b = await engine.launch(
    engine === chromium ? { executablePath: process.env.CHROMIUM_PATH } : {},
  );
  try {
    const p = await b.newPage({
      viewport: { width: 355, height: 812 },
      isMobile: true,
      hasTouch: true,
    });
    p.setDefaultTimeout(20000);
    const click = (s, r = p) => r.getByText(s, { exact: true }).first().click();
    const label = (s, r = p) => r.getByLabel(s, { exact: true });
    const fit = async () =>
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
    const entry = (s) =>
      p.locator(".stock-entry").filter({ hasText: s }).first();
    const snapshot = () =>
      p.evaluate(
        () =>
          new Promise((resolve) => {
            const req = indexedDB.open("shelf-private-stock");
            req.onsuccess = () => {
              const read = req.result
                .transaction("copy")
                .objectStore("copy")
                .get(1);
              read.onsuccess = () => resolve(read.result.state);
            };
          }),
      );
    if (process.env.PREVIOUS_HTML)
      await p.route(
        url,
        (r) =>
          r.fulfill({
            path: process.env.PREVIOUS_HTML,
            contentType: "text/html",
          }),
        { times: 1 },
      );
    await p.goto(url);
    await click("History");
    await click("Test a private inventory copy");
    const items = ["Mock cans", "Open cans", "Empty cans", "Edited cans"].map(
      (name, k) => ({
        name,
        category: "pantry",
        inventoryQuantity: k === 2 ? 0 : 3,
        inventoryEntries:
          k === 2
            ? []
            : [
                {
                  quantity: 3,
                  unit: k === 3 ? "pcs" : "g",
                  amount: k === 3 ? 1 : 320,
                  isOpened: k === 1,
                  location: "Shelf",
                },
              ],
      }),
    );
    await label("Paste inventory JSON").fill(
      JSON.stringify({
        format: "shelfcontrol-legacy-inventory",
        version: 1,
        items,
      }),
    );
    for (const t of [
      "Review pasted JSON",
      "Select all 4 items",
      "Review selection",
      "Start private test",
    ])
      await click(t);
    await entry("Mock cans").waitFor();
    const before = await snapshot();
    const file = {
      name: "test.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          format: "shelfcontrol-setup",
          version: 1,
          asOf: "2026-01-01",
          changes: before.items.map((i) => ({
            source: i.legacy,
            unit: "pcs",
            category: "Canned & Preserved Foods",
            packageLabel: "can",
            rules: i.batches.map(() => "count"),
          })),
        }),
      ),
    };
    const edit = entry("Edited cans");
    await edit.locator("summary").first().click();
    await edit.locator("input[name=amount]").first().fill("1");
    await edit.locator("button[value=consume]").first().click();
    await p.getByText(/2 pcs/).first().waitFor();
    await p.reload();
    async function load() {
      for (const s of ["History", "Review stock/units", "Load correction JSON"])
        await click(s);
      await label("Proposal file").setInputFiles(file);
    }
    await load();
    await p.getByText(/3 items · 1 need physical counts · 1 skipped/).waitFor();
    await fit();
    await click("Cancel setup");
    assert(!(await snapshot()).items.some((i) => i.setupDate));
    await label("Proposal file").setInputFiles(file);
    await click("Apply recommended setup");
    await p.getByText(/Setup saved · 3 items/).waitFor();
    await p.reload();
    await load();
    await p.getByText(/Nothing to apply/).waitFor();
    const saved = await snapshot();
    assert.deepEqual(
      saved.items.map((i) => i.legacy),
      before.items.map((i) => i.legacy),
    );
    assert.deepEqual(
      saved.items.map((i) => i.batches.map((b) => b.quantity)),
      [[3], [null], [], [2]],
    );
    await click("Inventory");
    const open = entry("Open cans");
    await open.locator("summary").first().click();
    await open.locator("input[name=amount]").first().fill("0");
    await click("Resolve", open);
    await p
      .getByText(/Physical count needed/)
      .first()
      .waitFor({ state: "hidden" });
    await p.waitForTimeout(500);
    assert.equal((await snapshot()).items[1].batches[0].quantity, 0);
    await click("History");
    await click("Inventory transfer");
    const downloading = p.waitForEvent("download");
    await click("Export current inventory");
    const path = await (await downloading).path();
    await label("Preview saved inventory").setInputFiles(path);
    await p.getByText(/Read-only copy · 4 items/).waitFor();
    assert.deepEqual(
      (await snapshot()).items,
      saved.items.map((i, j) =>
        j === 1
          ? { ...i, batches: i.batches.map((b) => ({ ...b, quantity: 0 })) }
          : i,
      ),
    );
    if (process.env.TEST_SHARED && engine === chromium) {
      const enter = async (who) => {
        const page = await b.newPage({
          viewport: { width: 375, height: 812 },
          isMobile: true,
        });
        page.setDefaultTimeout(15000);
        await page.goto("http://localhost:4181/");
        await click("Enter as " + who, page);
        await click("Household access", page);
        return page;
      };
      const a = await enter("alice");
      await label("New household name", a).fill("Transfer test");
      await click("Create household", a);
      const ticket = a.locator("details output").first();
      await ticket.filter({ hasText: /\S/ }).waitFor();
      const house = await ticket.innerText();
      await label("Household", a).selectOption(house);
      await label("Member ID", a).fill("bob");
      await click("Invite", a);
      await ticket.filter({ hasNotText: house }).waitFor();
      const token = await ticket.innerText();
      const other = await enter("bob");
      await label("Household ID", other).fill(house);
      await label("Invitation token", other).fill(token);
      await click("Join", other);
      await label("Household", other).selectOption(house);
      for (const page of [a, other]) await click("History", page);
      await click("Inventory transfer", a);
      await label("Preview saved inventory", a).setInputFiles(path);
      let interrupted = false;
      await a.route("**/api/household", async (route) => {
        if (
          !interrupted &&
          route.request().postDataJSON()?.command?.kind === "transfer"
        ) {
          interrupted = true;
          const r = await route.fetch();
          assert.equal(r.status(), 200);
          return route.abort();
        }
        return route.continue();
      });
      await click("Confirm import into this household", a);
      await click("Retry same action", a);
      for (const page of [a, other]) {
        await click("Count by location", page);
        await page
          .getByRole("combobox", { name: "Count location" })
          .selectOption("Shelf");
      }
      const row = (page) =>
        page.locator("form").filter({ hasText: "Mock cans" }).first();
      await row(other).locator("input").fill("0");
      await click("Save count", row(other));
      await row(a)
        .getByText(/Counted 0 pcs/)
        .waitFor();
      console.log("PASS interrupted import retry and second device count");
    }
    console.log(engine.name(), "setup OK");
  } finally {
    await b.close();
  }
}
