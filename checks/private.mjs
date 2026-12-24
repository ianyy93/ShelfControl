import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
const url = process.argv[2] || "http://127.0.0.1:4193/ShelfControl.html";
const stock = {
  format: "shelfcontrol-legacy-inventory",
  version: 1,
  items: [
    {
      id: "fixture-a",
      createdAt: "2026-01-01T12:30:00Z",
      updatedAt: "2026-01-02T12:30:00Z",
      name: "Test squash",
      category: "vegetables",
      inventoryQuantity: 1,
      inventoryEntries: [
        {
          quantity: 1,
          amount: 3,
          unit: "pcs",
          location: "Test shelf",
          expiryDate: "2099-12-31",
        },
      ],
      priceHistory: [{ price: 8.75, store: "Test market" }],
      activityHistory: [{ type: "added", quantity: 1 }],
    },
    { name: "Mystery greens", category: "Produce", inventoryQuantity: 3 },
    { name: "Excluded tub", inventoryQuantity: 7 },
  ],
};
for (const engine of [chromium, webkit]) {
  const b = await engine.launch(
    engine === chromium ? { executablePath: process.env.CHROMIUM_PATH } : {},
  );
  try {
    const context = await b.newContext({
      viewport: { width: 355, height: 812 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    const host = new URL("/synthetic-frame", url).href;
    const embedded = process.env.EMBED === "1";
    const unexpected = [];
    await page.route("**/*", (route) => {
      if (embedded && route.request().url() === host)
        return route.fulfill({
          contentType: "text/html",
          body:
            '<iframe width="330" height="760" sandbox="allow-scripts allow-same-origin allow-forms allow-downloads" src="' +
            url +
            '"></iframe>',
        });
      if (route.request().url() === url) return route.continue();
      unexpected.push(true);
      return route.abort();
    });
    await page.goto(embedded ? host : url);
    const p = embedded ? page.frameLocator("iframe") : page;
    const click = (t) => p.getByText(t, { exact: true }).first().click();
    const upload = async (paste = false) => {
      await click("History");
      await click("Test a private inventory copy");
      const input = p.getByLabel("Household stock JSON");
      const load = (text) =>
        input.setInputFiles({
          name: "stock.json",
          mimeType: "application/json",
          buffer: Buffer.from(text),
        });
      await load("{}");
      await p.getByText(/Cannot read this file/).waitFor();
      if (paste) {
        await p.getByLabel("Paste inventory JSON").fill(JSON.stringify(stock));
        await click("Review pasted JSON");
        const task = page.waitForEvent("download");
        await click("Download original import file");
        const file = await task;
        const stream = await file.createReadStream();
        let body = "";
        for await (const chunk of stream) body += chunk;
        assert.equal(body, JSON.stringify(stock));
        await file.delete();
      } else await load(JSON.stringify(stock));
      await p.getByText("Check category", { exact: false }).first().waitFor();
      await p.getByLabel("Test squash").check();
      await p.getByLabel("Mystery greens").check();
      await p
        .getByText(/Selected 2 of 3 · Batches 2 · Prices 1 · Activities 1/)
        .waitFor();
      await click("Review selection");
      await click("Cancel");
      await click("Review selection");
      await click("Start private test");
      await p.getByText("PRIVATE COPY · Local").waitFor();
      assert(
        !/Excluded tub|Pork chops/.test(await p.locator("main").innerText()),
      );
    };
    await upload(true);
    const stale = await page.context().newPage();
    await stale.goto(url);
    await stale.getByText("PRIVATE COPY · Local").waitFor();
    const summary = p
      .locator("main > details > summary")
      .filter({ hasText: "Test squash" });
    await summary.click();
    await p.getByText(/Test shelf.*Expires 2099/).waitFor();
    await p.getByLabel("Amount (pcs)", { exact: true }).first().fill("1");
    await click("Consume");
    await summary.filter({ hasText: "2 pcs" }).waitFor();
    await stale
      .locator("main > details > summary")
      .filter({ hasText: "Test squash" })
      .click();
    await stale.getByText("Use all", { exact: true }).first().click();
    await stale.getByText(/Private copy changed/).waitFor();
    await stale.close();
    await page.reload();
    await summary.filter({ hasText: "2 pcs" }).waitFor();
    await click("History");
    await click("Test squash · original records");
    await p
      .locator("pre:visible")
      .filter({ hasText: "8.75" })
      .first()
      .waitFor();
    await click("End private test");
    await click("Cancel");
    await click("End private test");
    await click("Return to sample");
    await p.getByText("PRIVATE SAMPLE · Offline").waitFor();
    await page.reload();
    await click("Inventory");
    await p
      .locator("summary")
      .filter({ hasText: "Pork chops" })
      .first()
      .waitFor();
    assert(
      !/Test squash|Mystery greens/.test(await p.locator("main").innerText()),
    );
    const clean = await page.evaluate(
      async () =>
        new Promise((resolve) => {
          const db = indexedDB.open("shelf-synthetic-v2");
          db.onsuccess = () => {
            const read = db.result
              .transaction("sample")
              .objectStore("sample")
              .getAll();
            read.onsuccess = () =>
              resolve(
                !/Test squash|Mystery greens/.test(JSON.stringify(read.result)),
              );
          };
        }),
    );
    assert(clean);
    await upload();
    assert.equal(unexpected.length, 0);
    console.log(
      "PASS",
      engine.name(),
      "selection, cancellation, isolated edit, original prices, exit and reload",
    );
  } finally {
    await b.close();
  }
}
