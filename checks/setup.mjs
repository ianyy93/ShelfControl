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
    console.log(engine.name(), "setup OK");
  } finally {
    await b.close();
  }
}
