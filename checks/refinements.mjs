import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const url = process.argv[2] || "http://127.0.0.1:4193/ShelfControl.html";
const file = (n) => readFileSync("muse/" + n + ".json", "utf8");
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(
    engine === chromium ? { executablePath: process.env.CHROMIUM_PATH } : {},
  );
  try {
    for (const width of [355, 1100]) {
      const p = await browser.newPage({
        viewport: { width, height: 810 },
        isMobile: width < 500,
        hasTouch: width < 500,
      });
      p.setDefaultTimeout(15000);
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("request", (r) => {
        if (r.url() !== url && !r.url().startsWith("data:"))
          errors.push("Unexpected request");
      });
      const text = (t, x = p) => x.getByText(t, { exact: true }).first();
      const click = async (t, x = p) => text(t, x).click();
      const label = (t) => p.getByLabel(t, { exact: true });
      const entry = (t) =>
        p.locator(".stock-entry").filter({ hasText: t }).first();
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
      const act = async (t) => {
        await p
          .getByRole("button", { name: "Actions · " + t, exact: true })
          .first()
          .click();
        await p.locator(".daily").waitFor();
      };
      const snap = () =>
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
      await p.goto(url);
      await click("Inventory");
      await act("Pork chops");
      const menu = p.locator(".daily");
      assert.equal(await menu.getByText(/Use whole pack/).count(), 2);
      await fit();
      if (process.env.CAPTURE && width < 500)
        await p.screenshot({ path: "/tmp/" + engine.name() + "-daily.png" });
      await menu
        .getByText(/Use whole pack · 4/)
        .first()
        .click();
      await click("Cancel");
      await menu
        .getByText(/Use whole pack · 5/)
        .first()
        .click();
      await click("Confirm use");
      await entry("Pork chops")
        .locator("summary")
        .first()
        .filter({ hasText: "4 pcs" })
        .waitFor();
      await act("Instant noodles");
      await click("Add to list", menu);
      await click("Shopping");
      await label("In cart: Instant noodles").check();
      await click("Inventory");
      await act("Instant noodles");
      await click("Record purchase", menu);
      assert.equal(await p.getByLabel("Match").inputValue(), "noodles");
      await label("Store").fill("Test stop");
      await click("3-pack");
      await click("Confirm purchase");
      await click("Inventory");
      await act("Instant noodles");
      await click("Record purchase", menu);
      await p
        .getByText(/Repeat quantity/)
        .first()
        .click();
      assert.equal(await label("Packs per bag").inputValue(), "3");
      await click("5-pack");
      assert.equal(await label("Packs per bag").inputValue(), "5");
      await click("Inventory");
      const carrots = entry("Carrots");
      await carrots.locator("summary").first().click();
      await carrots
        .getByText(/Prep shortcut/)
        .first()
        .click();
      await click("No prep", carrots);
      await click("Save shortcut · No prep", carrots);
      await p.getByText(/Prep shortcut saved/).waitFor();
      await p.reload();
      await click("Inventory");
      await carrots.locator("summary").first().click();
      await text("Prep shortcut · No prep", carrots).waitFor();
      console.log(
        "PASS",
        engine.name(),
        width,
        "daily pack cancel and choice, list and cart, purchase repeat and override, prep preference",
      );
      if (process.env.PREVIOUS_HTML)
        await p.route(
          url,
          (r) =>
            r.fulfill({
              contentType: "text/html",
              body: readFileSync(process.env.PREVIOUS_HTML),
            }),
          { times: process.env.UPGRADE_PARTIAL ? 2 : 1 },
        );
      await p.goto(url);
      await click("History");
      await click("Test a private inventory copy");
      await label("Paste inventory JSON").fill(file("inventory"));
      for (const t of [
        "Review pasted JSON",
        "Select all 11 items",
        "Review selection",
        "Start private test",
      ])
        await click(t);
      await entry("Trial tins").waitFor();
      const before = await snap();
      await p.reload();
      await entry("Trial tins").waitFor();
      assert.deepEqual(await snap(), before);
      if (process.env.PREVIOUS_HTML && before.items[3].category === "Other") {
        assert.equal(before.items[3].category, "Other");
        await click("Review imported items");
        for (const [name, category] of [
          ["Waffle rounds", "Frozen Breakfast"],
          ["Oat cups", "Breakfast"],
        ]) {
          const r = p
            .locator(".review-legacy > details")
            .filter({ hasText: name });
          await r.locator("summary").click();
          await r.locator("select").selectOption(category);
          await click("Confirm category", r);
          await r.waitFor({ state: "detached" });
        }
      }
      const review = async () => {
        await click("History");
        await click("Review stock/units");
      };
      await review();
      await click("Load correction JSON");
      await label("Paste proposal").fill(file("proposal"));
      await click("Preview corrections");
      await p.getByText(/2 proposals/).waitFor();
      const card = p
        .locator(".stock-review > details")
        .filter({ hasText: "Trial tins" })
        .first();
      await card.locator("summary").first().click();
      await card.getByLabel(/Batch 2/).uncheck();
      await card.getByLabel("Confirmed amount (can)").first().fill("4");
      const apply = async () => {
        await card.getByLabel(/I checked/).check();
        await click("Review changes · 1");
        await click("Apply checked changes");
        await p.getByText(/Stock review saved/).waitFor();
      };
      await apply();
      const partial = await snap();
      if (process.env.UPGRADE_PARTIAL)
        console.log("Upgrading edited v14 fixture");
      assert.deepEqual(
        partial.items[7].batches.map((b) => b.quantity),
        [4, 5],
      );
      await p.reload();
      if (process.env.UPGRADE_PARTIAL) {
        await entry("Trial tins").waitFor();
        assert.deepEqual(await snap(), partial);
      }
      await review();
      await p.getByLabel("Review filter").selectOption("partial");
      await card.locator("summary").first().click();
      await card.getByLabel("Confirmed amount (can)").waitFor();
      assert.equal(await card.getByLabel("Confirmed amount (can)").count(), 1);
      await card.getByLabel("Confirmed amount (can)").fill("3");
      await fit();
      await apply();
      const after = await snap();
      assert.deepEqual(
        after.items[7].batches.map((b) => b.quantity),
        [4, 3],
      );
      assert.deepEqual(partial.items[7].batches[0], after.items[7].batches[0]);
      assert.deepEqual(before.items[7].legacy, after.items[7].legacy);
      await click("Shopping");
      await p.locator(".targets summary").first().click();
      const category = async (c, n, u, rate) => {
        await p.getByLabel("Plan category").selectOption(c);
        await label("Shared target").fill(n);
        if (rate) await p.getByLabel(/Meals per unit/).fill(rate);
        if (u) await p.getByLabel("Target unit").selectOption(u);
        await click("Save category target");
        const g = p.locator(".goal").filter({ hasText: c }).last();
        await g.waitFor();
        await fit();
        return g;
      };
      const noodles = await category("Noodles & Dry Staples", "5", "pack");
      await noodles.getByText(/5 of 5 pack/).waitFor();
      assert(!(await noodles.textContent()).includes("Long grain rice"));
      const cold = await category("Frozen Breakfast", "4", "pcs", "0.5");
      await cold.getByText(/2 of 4 meals/).waitFor();
      const warm = await category("Breakfast", "2");
      await warm.getByText(/0 of 2 meals/).waitFor();
      await warm.locator("summary").click();
      await warm.getByText(/missing a quantity or meal estimate/).waitFor();
      const dinner = await category(
        "Frozen Entrées & Prepared Meals",
        "3",
        "pack",
        "1",
      );
      await dinner.getByText(/2 of 3 meals/).waitFor();
      if (process.env.CAPTURE && width < 500)
        await p.screenshot({ path: "/tmp/" + engine.name() + "-target.png" });
      await p.reload();
      await click("Shopping");
      await noodles.getByText(/5 of 5 pack/).waitFor();
      console.log(
        "PASS",
        engine.name(),
        width,
        "private upgrade, partial resume, category stock and three independent meal targets",
      );
      await click("Record purchase");
      await click("Import assistant JSON");
      const load = async (n) => {
        await label("Assistant JSON").fill(file(n));
        await click("Review import");
      };
      await load("receipt");
      await click("Confirm purchase");
      await p.getByText(/Check item 1/).waitFor();
      const lines = p.locator(".purchase-entry");
      await lines
        .last()
        .locator(".matches button")
        .filter({ hasText: "Ginger noodles" })
        .first()
        .click();
      await lines
        .last()
        .getByLabel(/Uncertain/)
        .uncheck();
      for (const box of await p.locator(".confirm-line input").all())
        await box.check();
      await click("Confirm purchase");
      await p.getByText(/Purchase recorded/).waitFor();
      await load("repeat");
      await p
        .locator(".matches button")
        .filter({ hasText: "Pebble original trio" })
        .first()
        .waitFor();
      await p.locator(".confirm-line input").check();
      await click("Confirm purchase");
      await p.getByText(/Purchase recorded/).waitFor();
      await click("Inventory");
      await entry("Sesame noodles").filter({ hasText: "9 packs" }).waitFor();
      await entry("Ginger noodles").filter({ hasText: "unknown" }).waitFor();
      await click("Record purchase");
      await click("Import assistant JSON");
      await load("repeat");
      await p.getByText(/Possible duplicate/).waitFor();
      assert.deepEqual(errors, []);
      console.log(
        "PASS",
        engine.name(),
        width,
        "Muse fixtures, human review, alias, unknown quantity, duplicate, no external requests",
      );
      await p.close();
    }
  } finally {
    await browser.close();
  }
}
