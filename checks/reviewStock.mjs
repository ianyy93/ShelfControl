import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const url = process.argv[2] || "http://127.0.0.1:4193/ShelfControl.html";
const items = [
  {
    name: "Test tins",
    category: "pantry",
    inventoryQuantity: 10,
    inventoryEntries: [425, 180].map((amount, j) => ({
      quantity: 5,
      amount,
      unit: "g",
      location: j ? "Shelf" : "Pantry",
      brand: "Bay",
    })),
    priceHistory: [
      { date: "2025-01-01", price: 5, quantity: 2, unitStr: "can" },
    ],
    activityHistory: [{ date: "2025-01-01", type: "added", quantity: 10 }],
  },
  {
    name: "Edited apples",
    category: "fruits",
    inventoryQuantity: 1,
    inventoryEntries: [
      { quantity: 1, amount: 3, unit: "pcs", location: "Shelf" },
    ],
  },
  {
    name: "Soup bones",
    category: "Meat & Seafood",
    inventoryQuantity: 1,
    inventoryEntries: [{ quantity: 1, amount: 1.2, unit: "kg" }],
  },
  {
    name: "Empty jar",
    category: "pantry",
    inventoryQuantity: 0,
    inventoryEntries: [],
  },
];
const corrections = {
  format: "shelfcontrol-stock-review",
  version: 1,
  changes: items.slice(0, 3).map((source, k) => ({
    source,
    category: ["Canned & Preserved Foods", "Fruits", "Meat & Seafood"][k],
    unit: ["can", "pcs", "portion"][k],
    batches: [["packages", "packages"], ["contents"], ["check"]][k],
  })),
};
for (const engine of [chromium, webkit]) {
  const b = await engine.launch(
    engine === chromium ? { executablePath: process.env.CHROMIUM_PATH } : {},
  );
  try {
    const page = async () => {
      const p = await b.newPage({
        viewport: { width: 355, height: 812 },
        isMobile: true,
        hasTouch: true,
      });
      p.setDefaultTimeout(10000);
      p.on("pageerror", (err) => console.error(err.message));
      return p;
    };
    const p = await page();
    let current = p;
    const click = (t, r = current) =>
      r.getByText(t, { exact: true }).first().click();
    const label = (t, r = current) => r.getByLabel(t, { exact: true });
    const fit = async () =>
      assert(
        await current.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
    const entry = (t) =>
      current.locator(".stock-entry").filter({ hasText: t }).first();
    if (process.env.PREVIOUS_HTML)
      await p.route(
        url,
        (r) =>
          r.fulfill({
            contentType: "text/html",
            body: readFileSync(process.env.PREVIOUS_HTML),
          }),
        { times: 1 },
      );
    await p.goto(url);
    await click("History");
    await click("Test a private inventory copy");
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
    const apples = p
      .locator("main > details")
      .filter({
        has: p.locator(":scope > summary").filter({ hasText: "Edited apples" }),
      })
      .first();
    await apples.locator("summary").first().click();
    await label("Amount (pcs)", apples).fill("1");
    await click("Consume", apples);
    await apples
      .locator("summary")
      .first()
      .filter({ hasText: "2 pcs" })
      .waitFor();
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
    const before = await snapshot();
    await p.reload();
    await p.getByText("PRIVATE COPY · Local").waitFor();
    assert.deepEqual(await snapshot(), before);
    assert.equal(await entry("Empty jar").count(), 0);
    await entry("Soup bones").filter({ hasText: "Needs review" }).waitFor();
    await label("Show out of stock").check();
    await entry("Empty jar").waitFor();
    await label("Show out of stock").uncheck();
    await label("Search inventory").fill("jar");
    await entry("Empty jar").waitFor();
    await click("History");
    await click("Review stock/units");
    await click("Load correction JSON");
    if (engine === webkit)
      await label("Proposal file").setInputFiles({
        name: "proposal.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(corrections)),
      });
    else {
      await label("Paste proposal").fill(JSON.stringify(corrections));
      await click("Preview corrections");
    }
    await p.getByText(/2 proposals · 1 skipped/).waitFor();
    await p.getByText(/Changed since import/).waitFor();
    const card = (t) =>
      p.locator(".stock-review > details").filter({ hasText: t }).first();
    const bones = card("Soup bones");
    await bones.locator("summary").first().click();
    assert.equal(
      await label("Confirmed amount (portion)", bones).inputValue(),
      "",
    );
    assert(await bones.getByLabel(/I checked/).isDisabled());
    const tins = card("Test tins");
    await tins.locator("summary").first().click();
    await tins.getByText("After · 10 can", { exact: true }).waitFor();
    await fit();
    if (process.env.CAPTURE)
      await p.screenshot({ path: "/tmp/" + engine.name() + "-review.png" });
    await tins.getByLabel(/I checked/).check();
    await click("Review changes · 1");
    await click("Cancel");
    assert.deepEqual(await snapshot(), before);
    await click("Review changes · 1");
    await click("Apply checked changes");
    await p.getByText("Stock review saved").waitFor();
    await p.reload();
    await entry("Test tins")
      .locator("summary")
      .first()
      .filter({ hasText: "10 cans" })
      .click();
    const after = await snapshot();
    assert.deepEqual(after.items.slice(1), before.items.slice(1));
    assert.deepEqual(after.items[0].legacy, before.items[0].legacy);
    assert.deepEqual(
      after.items[0].batches.map((x) => x.id),
      before.items[0].batches.map((x) => x.id),
    );
    assert.deepEqual(
      after.items[0].batches.map((x) => [x.retail.size, x.quantity]),
      [
        [425, 5],
        [180, 5],
      ],
    );
    assert.equal(after.revision, before.revision + 1);
    await click("History");
    await click("Review stock/units");
    await p.getByText(/Reviewed previously/).waitFor();
    console.log(
      "PASS",
      engine.name(),
      "local upgrade, empty/unknown, edited skip, proposal cancel + commit, history, IDs and reload",
    );
    const q = await page();
    current = q;
    await q.goto(url);
    await click("Record purchase");
    await label("Name").fill("Canned tomatos");
    const opt = q.locator(".matches button").filter({ hasText: "Orchard" });
    await opt.waitFor();
    await fit();
    await opt.click();
    assert.equal(await q.getByLabel("Match").inputValue(), "tomatoes");
    await q.getByText(/Brand & size · Orchard/).waitFor();
    await click("Clear");
    await click("Import assistant JSON");
    const raw = {
      id: "synthetic",
      store: "Fixture",
      date: "2026-01-03",
      source: "manual",
      lines: [
        {
          name: "Canned tomatoes",
          itemId: "tomatoes",
          inventoryUnit: "can",
          inventoryQuantity: 1,
          purchaseUnit: "can",
          purchased: 1,
          retail: { brand: "Field", size: 180, unit: "g" },
          confirmed: true,
        },
        {
          name: "Sample new tea",
          inventoryQuantity: 3,
          inventoryUnit: "box",
          purchased: 3,
          purchaseUnit: "box",
        },
      ],
    };
    await label("Assistant JSON").fill(JSON.stringify(raw));
    await click("Review import");
    await q
      .locator(".matches button")
      .filter({ hasText: /Different brand/ })
      .first()
      .waitFor();
    const boxes = q.locator(".confirm-line input");
    assert.equal(await boxes.count(), 2);
    await click("Confirm purchase");
    await q.getByText(/Check item 1/).waitFor();
    await boxes.first().check();
    await click("Confirm purchase");
    await q.getByText(/Check item 2/).waitFor();
    await boxes.last().check();
    await label("Stock quantity (can)").fill("2");
    assert(!(await boxes.first().isChecked()));
    await boxes.first().check();
    await fit();
    await click("Confirm purchase");
    await q.getByText("Purchase recorded").waitFor();
    await click("Review import");
    await q.getByText(/Possible duplicate/).waitFor();
    await click("Inventory");
    await entry("Sample new tea").filter({ hasText: "3 box" }).waitFor();
    await entry("Canned tomatoes").filter({ hasText: "12 cans" }).waitFor();
    console.log(
      "PASS",
      engine.name(),
      "manual fuzzy variant, conflicting brands, per-line assistant confirmation, edit invalidation, create and duplicate block",
    );
  } finally {
    await b.close();
  }
}
