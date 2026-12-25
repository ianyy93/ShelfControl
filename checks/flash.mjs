import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(
    engine === chromium ? { executablePath: process.env.CHROMIUM_PATH } : {},
  );
  try {
    const page = await browser.newPage({
      viewport: { width: 360, height: 800 },
      isMobile: true,
    });
    page.setDefaultTimeout(15000);
    const click = (t) => page.getByText(t, { exact: true }).first().click();
    await page.goto("http://127.0.0.1:4193/ShelfControl.html");
    await click("Record purchase");
    await click("Import assistant JSON");
    const draft = {
      id: "fixtureA",
      receiptRef: "original",
      store: "Fixture",
      date: "2026-01-01",
      lines: [
        {
          name: "Instant noodles",
          purchaseUnit: "pack",
          inventoryUnit: "pack",
          inventoryQuantity: 2,
          purchased: 2,
          totalPrice: 4,
          expires: "2020-01-01",
        },
      ],
    };
    const load = async (x) => {
      await page.getByLabel("Assistant JSON").fill(JSON.stringify(x));
      await click("Review import");
      await page.locator(".confirm-line input").check();
    };
    await load(draft);
    await click("Confirm purchase");
    await page.getByText(/Purchase recorded/).waitFor();
    await load({
      ...draft,
      id: "fixtureB",
      receiptRef: "another",
      date: "2026-01-02",
      total: 9,
      lines: [{ ...draft.lines[0], totalPrice: 4.01 }],
    });
    const ack = page.getByLabel(/Separate receipt/);
    await ack.check();
    await page.getByLabel("Total price", { exact: true }).fill("4.02");
    assert(!(await ack.isChecked()));
    assert(!(await page.locator(".confirm-line input").isChecked()));
    await click("Inventory");
    await page.getByRole("button", { name: /Review stock ·/ }).click();
    await page
      .getByRole("button", { name: /Instant noodles · Expired/ })
      .click();
    const row = page
      .locator(".stock-entry section")
      .filter({ hasText: "2020-01-01" })
      .last();
    await row.getByLabel(/Expired · discard/).check();
    assert.equal(await row.locator('button[value="consume"]').count(), 0);
    await row.getByText("Discard batch").click();
    await row.waitFor({ state: "detached" });
    await page.reload();
    await click("History");
    await page
      .getByText(/discard Instant noodles/)
      .first()
      .waitFor({ state: "attached" });
    await click("Inventory");
    await page
      .getByRole("button", { name: "Actions · Instant noodles" })
      .click();
    await page.getByLabel("List amount (pack)").fill("3");
    await click("Add to list");
    await click("Record purchase");
    await click("Import assistant JSON");
    await load({
      ...draft,
      id: "unknown",
      store: "Other shop",
      receiptRef: "unknown",
      lines: [
        {
          ...draft.lines[0],
          expires: undefined,
          purchaseUnit: "bag",
          purchased: 1,
          inventoryQuantity: null,
        },
      ],
    });
    await click("Confirm purchase");
    await page.getByText(/Purchase recorded/).waitFor();
    await click("Shopping");
    const list = page.locator("summary").filter({ hasText: "Instant noodles" });
    await list
      .filter({ hasText: /3 pack/ })
      .first()
      .waitFor();
    await click("Inventory");
    const noodle = page
      .locator(".stock-entry")
      .filter({ hasText: "Instant noodles" })
      .first();
    await noodle.locator("summary span").first().click();
    const unknown = noodle
      .locator("section")
      .filter({ hasText: "Reduce list" })
      .last();
    await unknown.getByLabel("Amount (pack)", { exact: true }).fill("2");
    await unknown.getByLabel(/Reduce list/).check();
    await unknown.getByText("Resolve", { exact: true }).click();
    await unknown.waitFor({ state: "detached" });
    await page.reload();
    await click("Shopping");
    await list
      .filter({ hasText: /1 pack/ })
      .first()
      .waitFor();
    console.log(
      "PASS",
      engine.name(),
      "resolve unknown with list adjustment across reload",
    );
    console.log(
      "PASS",
      engine.name(),
      "expired discard, near receipt, totals and review invalidation",
    );
  } finally {
    await browser.close();
  }
}
