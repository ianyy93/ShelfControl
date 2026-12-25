import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const url = process.argv[2] || "http://127.0.0.1:4193/ShelfControl.html";
const day = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Toronto",
}).format(new Date());
const date = (n) =>
  new Date(Date.parse(day) + 86400000 * n).toISOString().slice(0, 10);
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(
    engine === chromium ? { executablePath: process.env.CHROMIUM_PATH } : {},
  );
  try {
    for (const width of [355, 1120]) {
      const p = await browser.newPage({
        viewport: { width, height: 812 },
        isMobile: width < 400,
        hasTouch: width < 400,
      });
      p.setDefaultTimeout(12000);
      const click = (text, root = p) =>
        root.getByText(text, { exact: true }).first().click();
      const button = (text, root = p) =>
        root.getByRole("button", { name: text, exact: true }).first().click();
      const label = (text, root = p) => root.getByLabel(text, { exact: true });
      const fit = async () =>
        assert(
          await p.evaluate(
            () =>
              document.documentElement.scrollWidth <= innerWidth + 1 &&
              [...document.querySelectorAll("dialog[open]")].every(
                (e) => e.scrollWidth <= e.clientWidth + 1,
              ),
          ),
        );
      const shot = async (name) => {
        if (process.env.CAPTURE && width < 400)
          await p.screenshot({
            path: "/tmp/" + engine.name() + "-" + name + ".png",
          });
      };
      await p.goto(url);
      await label("In cart: Laundry detergent").check();
      const row = p.locator(".list-row").first();
      await row.locator("summary").click();
      await button("Check price", row);
      const panel = p.getByRole("dialog");
      assert.equal(await panel.locator(".bars span").count(), 0);
      await panel.getByRole("checkbox").check();
      assert.equal(await panel.locator(".bars span").count(), 5);
      assert.deepEqual(
        await panel.locator(".price-stats b").allTextContents(),
        ["11.00", "11.00", "9.00"],
      );
      await label("Total CAD", panel).fill("15");
      await label("Quantity", panel).fill("2");

      await panel.getByText(/Below your typical price/).waitFor();
      await fit();
      await shot("price");
      await label("Total CAD", panel).fill("30");
      await panel.getByText(/Above typical/).waitFor();
      await click("Price records · newest first", panel);
      await panel
        .getByText(/Corner shop · 11.00/)
        .first()
        .waitFor();
      await button("Close", panel);
      await shot("list");
      assert(await label("In cart: Laundry detergent").isChecked());
      await button("Record item", row);
      assert.equal(await p.getByLabel("Match").inputValue(), "detergent");
      await label("Store").fill("Shop");
      await label("Stock quantity (bottle)").fill("1");
      await label("Total price").fill("9");
      await button("Check price");
      await panel.waitFor();
      await button("Close", panel);
      assert.equal(await label("Store").inputValue(), "Shop");
      await click("Confirm purchase");
      await p.getByText(/Purchase recorded/).waitFor();
      await click("Shopping");
      await p.getByText("No items on the list yet.").waitFor();
      await click("Inventory");
      const entries = p.locator(".stock-entry");
      const detergent = entries.filter({ hasText: "Laundry detergent" });
      await detergent.locator("summary").first().click();
      await button("Check price", detergent);
      await panel.waitFor();
      await button("Close", panel);
      await label("Group inventory").selectOption("location");
      await label("Sort inventory").selectOption("late");
      await label("Search inventory").fill("tomatoes");
      const totals = () =>
        entries.locator(":scope > summary b").allTextContents();
      assert.deepEqual(await totals(), ["2 cans", "8 cans"]);
      await fit();
      await shot("locations");
      await entries.first().locator("summary").first().click();
      assert.equal(
        await entries
          .first()
          .locator("section")
          .filter({ hasText: "Main floor pantry" })
          .count(),
        0,
      );
      await button("Next 7 days");
      await p.getByText("No matching stock.").waitFor();
      await p.reload();
      await click("Inventory");
      assert.equal(await label("Group inventory").inputValue(), "location");
      assert.equal(await label("Sort inventory").inputValue(), "late");
      console.log(
        "PASS",
        engine.name(),
        width,
        "cart, quote, purchase, stock and local totals",
      );
      if (width < 400 && process.env.PREVIOUS_HTML) {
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
        const entries = [-1, 0, 6, 7, null].map((n, j) => ({
          quantity: 1,
          amount: j + 1,
          unit: "pcs",
          location: j < 3 ? "Shelf" : "",
          dateBought: date(-9 + j),
          expiryDate: n === null ? undefined : date(n),
        }));
        await label("Paste inventory JSON").fill(
          JSON.stringify({
            format: "shelfcontrol-legacy-inventory",
            version: 1,
            items: [
              {
                name: "Fixture",
                category: "vegetables",
                inventoryQuantity: 5,
                inventoryEntries: entries,
                priceHistory: [
                  {
                    date: date(-14),
                    price: 2,
                    quantity: 1,
                    unitStr: "pcs",
                    store: "Synthetic",
                  },
                ],
                activityHistory: [{ type: "added", date: day, quantity: 1 }],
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
          .filter({ hasText: "Fixture" })
          .click();
        await p.locator(".size-group > summary").first().click();
        await click("Use or edit");
        await label("Amount (pcs)").first().fill("1");
        await click("Consume");
        await p.getByText("14 pcs", { exact: true }).waitFor();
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
        const before = await snapshot();
        await p.reload();
        await p.getByText("PRIVATE COPY · Local").waitFor();
        await label("Group inventory").selectOption("category");
        await button("Expired");
        assert.deepEqual(await totals(), ["1 pcs"]);
        await button("Next 7 days");
        assert.deepEqual(await totals(), ["4 pcs"]);
        await button("All");
        assert.deepEqual(await totals(), ["14 pcs"]);
        await label("Group inventory").selectOption("location");
        assert.deepEqual(await totals(), ["5 pcs", "9 pcs"]);
        await button("Filters");
        await button("Expiry unknown");
        assert.deepEqual(await totals(), ["5 pcs"]);
        assert.deepEqual(await snapshot(), before);
        console.log(
          "PASS",
          engine.name(),
          "v11 edited private copy unchanged, date boundaries, filtered subtotals",
        );
      }
      if (width === 355) {
        const q = await browser.newPage({
          viewport: { width, height: 812 },
          isMobile: true,
          hasTouch: true,
        });
        q.setDefaultTimeout(12000);
        await q.goto(url);
        await click("History", q);
        await click("Test a private inventory copy", q);
        const inventoryEntries = [
          [5, "Pantry", 425, 14],
          [4, "Shelf", 180, 10],
          [1, "Shelf", 180, -1],
        ].map(([quantity, location, packageSize, n]) => ({
          quantity,
          location,
          packageSize,
          packageUnit: "g",
          amount: 1,
          unit: "can",
          expiryDate: date(n),
        }));
        await label("Paste inventory JSON", q).fill(
          JSON.stringify({
            format: "shelfcontrol-legacy-inventory",
            version: 1,
            items: [
              {
                name: "Test cans",
                category: "Canned & Preserved Foods",
                inventoryQuantity: 10,
                inventoryEntries,
                priceHistory: [
                  {
                    date: day,
                    price: 5,
                    quantity: 2,
                    unitStr: "can",
                    currency: "CAD",
                  },
                ],
              },
            ],
          }),
        );
        for (const t of [
          "Review pasted JSON",
          "Select all 1 items",
          "Review selection",
          "Start private test",
        ])
          await click(t, q);
        const rows = q.locator(".stock-entry"),
          sum = () => rows.locator(":scope > summary b").allTextContents();
        await rows.first().waitFor();
        assert.deepEqual(await sum(), ["10 cans"]);
        await rows
          .locator("summary")
          .first()
          .filter({ hasText: "1 expired" })
          .click();
        await button("Check price", rows);
        await q.getByText(/No comparable history/).waitFor();
        await button("Close", q);
        await click("Default consume · manual", q);
        await q
          .getByRole("combobox", { name: "Default consume" })
          .selectOption("fixed");
        await click("Save default", q);
        await q.getByText("Default consume · 1 can", { exact: true }).waitFor();
        await label("Group inventory", q).selectOption("location");
        assert.deepEqual(await sum(), ["5 cans", "5 cans"]);
        await button("Expired", q);
        assert.deepEqual(await sum(), ["1 can"]);
        await rows.first().locator("summary").first().click();
        assert.equal(
          await rows.getByRole("button", { name: "Use 1 can" }).count(),
          0,
        );
        await button("All", q);
        const shelf = rows.last();
        if (!(await shelf.evaluate((e) => e.open)))
          await shelf.locator("summary").first().click();
        await button("Use 1 can", shelf);
        await shelf
          .locator(":scope > summary b")
          .filter({ hasText: "4 cans" })
          .waitFor();
        assert.deepEqual(await sum(), ["5 cans", "4 cans"]);
        await button("Expired", q);
        assert.deepEqual(await sum(), ["1 can"]);
        await click("History", q);
        await click("Test cans · original records", q);
        const original = JSON.parse(
          await q.locator("details[open] pre").first().textContent(),
        );
        assert.equal(original.priceHistory[0].quantity, 2);
        assert.equal(original.priceHistory[0].price, 5);
        await q.close();
        console.log(
          "PASS",
          engine.name(),
          "10 recorded, 1 expired, 5 per location, scoped use and untouched ambiguous price",
        );
      }
      await p.close();
    }
  } finally {
    await browser.close();
  }
}
