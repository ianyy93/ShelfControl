import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const url = process.argv[2] || "http://127.0.0.1:4193/ShelfControl.html";
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(
    engine === chromium ? { executablePath: process.env.CHROMIUM_PATH } : {},
  );
  try {
    const p = await browser.newPage({
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
    });
    p.setDefaultTimeout(15000);
    const click = (t, x = p) => x.getByText(t, { exact: true }).first().click();
    const label = (t) => p.getByLabel(t, { exact: true });
    const item = (t) =>
      p.locator(".stock-entry").filter({ hasText: t }).first();
    const top = (el) => el.locator(":scope > summary");
    const fit = async () =>
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
    await p.goto(url);
    await click("Inventory");
    const beans = item("Canned beans");
    await p.setViewportSize({ width: 320, height: 700 });
    await top(beans).click();
    await beans.locator(".suggestion-settings").waitFor();
    await top(beans).getByText("2 cans", { exact: true }).waitFor();
    await top(beans).click();
    await click("Use now · 1 can", top(beans));
    await top(beans).getByText("1 can", { exact: true }).waitFor();
    assert.equal(await beans.evaluate((el) => el.open), false);
    await p.setViewportSize({ width: 375, height: 812 });
    const tins = item("Canned tomatoes");
    await top(tins).filter({ hasText: "10 cans" }).click();
    const group = tins.locator(".size-group");
    assert.equal(await group.count(), 2);
    await top(group.first()).filter({ hasText: "5 cans" }).click();
    await click("Use 1 can", group.first().locator("section").first());
    await top(tins).filter({ hasText: "9 cans" }).waitFor();
    await top(group.first()).filter({ hasText: "4 cans" }).waitFor();
    await fit();
    if (process.env.CAPTURE)
      await p.screenshot({ path: "/tmp/" + engine.name() + "-sizes.png" });
    const start = async () => {
      await click("Record purchase");
      await label("Store").fill("Fixture");
      await p.getByLabel("Match").selectOption("tomatoes");
      await click("Brand & size · Optional");
    };
    await start();
    await p
      .getByLabel("Saved variant")
      .selectOption({ label: "Orchard · 425 g" });
    await label("Stock quantity (can)").fill("2");
    await label("Total price").fill("8.50");
    await p.getByText(/Effective cost · CAD 1.00/).waitFor();
    await click("Confirm purchase");
    await p.getByText(/Purchase recorded/).waitFor();
    await click("History");
    await p
      .locator(".group details > summary")
      .filter({ hasText: "Fixture" })
      .first()
      .click();
    await p.getByText("Orchard · 425 g · CAD 1.00 / 100 g").waitFor();
    await start();
    await label("Brand").fill("Green");
    await label("Retail size").fill("250");
    await p.getByLabel("Size unit").selectOption("g");
    await label("Stock quantity (can)").fill("1");
    await click("Confirm purchase");
    await p.getByText(/Purchase recorded/).waitFor();
    await click("Inventory");
    await top(tins).filter({ hasText: "12 cans" }).click();
    assert.equal(await group.count(), 3);
    const added = group.filter({ hasText: "Green" });
    await top(added).click();
    await click("Use or edit", added);
    await click("Brand & size · Green · 250 g", added);
    await added.getByLabel("Brand", { exact: true }).fill("Green Fields");
    await fit();
    await click("Save / move", added);
    await added.getByText(/1 can · Green Fields/).waitFor();
    await top(tins).filter({ hasText: "12 cans" }).waitFor();
    await p.reload();
    await start();
    assert(
      (await p.getByLabel("Saved variant").innerText()).includes(
        "Green · 250 g",
      ),
    );
    console.log(
      "PASS",
      engine.name(),
      "size and brand groups, selected consumption, price and reuse",
    );
    if (process.env.PREVIOUS_HTML) {
      const old = readFileSync(process.env.PREVIOUS_HTML);
      await p.route(
        url,
        (r) => r.fulfill({ contentType: "text/html", body: old }),
        { times: 1 },
      );
      await p.goto(url);
      await click("History");
      await click("Test a private inventory copy");
      await label("Paste inventory JSON").fill(
        JSON.stringify({
          format: "shelfcontrol-legacy-inventory",
          version: 1,
          items: [
            {
              name: "Fixture corn",
              category: "Other",
              inventoryQuantity: 10,
              inventoryEntries: [
                {
                  quantity: 5,
                  amount: 425,
                  unit: "g",
                  location: "Pantry",
                  isOpened: true,
                },
                { quantity: 5, amount: 180, unit: "g", location: "Shelf" },
              ],
            },
          ],
        }),
      );
      await click("Review pasted JSON");
      await click("Select all 1 items");
      await click("Review selection");
      await click("Start private test");
      await p
        .locator("main > details > summary")
        .filter({ hasText: "Fixture corn" })
        .click();
      await label("Amount (g)").first().fill("100");
      await click("Consume");
      await p.getByText("2925 g", { exact: true }).waitFor();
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
                read.onsuccess = () => resolve(read.result);
              };
            }),
        );
      const edited = await snapshot();
      await p.reload();
      const corn = item("Fixture corn");
      await top(corn).filter({ hasText: "2925 g" }).click();
      assert.equal(await corn.locator(".size-group").count(), 2);
      await top(corn.locator(".size-group").first())
        .filter({ hasText: "425 g" })
        .click();
      await p.getByText(/Opened · Pantry/).waitFor();
      assert.deepEqual(await snapshot(), edited);
      await fit();
      console.log(
        "PASS",
        engine.name(),
        "unchanged edited v10 copy, legacy sizes and opened state",
      );
    }
  } finally {
    await browser.close();
  }
}
