import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const context = await browser.newContext({
    viewport: { width: 375, height: 812 },
    isMobile: true,
    hasTouch: true,
  });
  const url = process.argv[2] || "http://localhost:4173";
  const p = await context.newPage();
  p.setDefaultTimeout(8000);
  p.on("pageerror", console.error);
  context.on("request", (r) => {
    if (!r.url().startsWith(url) && !r.url().startsWith("data:"))
      console.error("external", r.url());
  });
  const click = (t, page = p) =>
    page.getByText(t, { exact: true }).first().click();
  const fill = (t, v, page = p) =>
    page.getByLabel(t, { exact: true }).first().fill(v);
  const check = async () =>
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  await p.goto(url);
  await p.getByText(/3 meals covered/).waitFor();
  await check();
  await click("Inventory");
  await p.getByText("9 pcs", { exact: true }).waitFor();
  await p.getByText("1 portion", { exact: true }).waitFor();
  await p.getByText("4 packs", { exact: true }).waitFor();
  await p.locator("summary").first().click();
  await fill("Amount (head)", "0.5");
  await click("Consume");
  await p.locator("summary").first().getByText("0.5 head").waitFor();
  await check();
  await click("Record purchase");
  await click("Sample scan · no upload");
  await check();
  for (const box of await p.locator(".confirm-line input").all())
    await box.check();
  await click("Confirm purchase");
  await p.getByText(/Purchase recorded/).waitFor();
  await click("Sample scan · no upload");
  for (const box of await p.locator(".confirm-line input").all())
    await box.check();
  await click("Confirm purchase");
  await p.getByText(/Possible duplicate/).waitFor();
  await click("Inventory");
  const pork = p
    .locator("details")
    .filter({ has: p.locator("summary").filter({ hasText: "Pork chops" }) })
    .first();
  await pork.locator(":scope > summary").click();
  const tray = pork.locator("section").filter({ hasText: "Count chops" });
  await fill("Amount (pcs)", "9", tray);
  await click("Resolve", tray);
  await tray.getByText(/9 pcs/).waitFor();
  await fill("Amount (pcs)", "4", tray);
  await fill("Location", "Freezer", tray);
  await fill("Label", "Bag A", tray);
  await click("Split to label & location", tray);
  await pork.getByText("4 pcs · Bag A", { exact: true }).waitFor();
  await pork.getByText(/5 pcs · Count/).waitFor();
  await pork.getByText("18 pcs").waitFor();
  await check();
  await click("Shopping");
  await p
    .getByText(/4 meals covered/)
    .first()
    .waitFor();
  await p.getByText(/Canned beans ·/).waitFor();
  const q = await context.newPage();
  q.setDefaultTimeout(5000);
  await q.goto(url);
  await Promise.all(
    [p, q].map(async (page, i) => {
      await click("Record purchase", page);
      await fill("Store", "Market " + i, page);
      await page.getByLabel("Match").selectOption("noodles");
      assert.equal(await page.getByLabel("Purchase unit").count(), 0);
      await fill("Stock quantity (pack)", "1", page);
    }),
  );
  await Promise.all([p, q].map((page) => click("Confirm purchase", page)));
  await Promise.all(
    [p, q].map((page) =>
      page.getByText(/Purchase recorded/).waitFor({ timeout: 3000 }),
    ),
  );
  await p.reload();
  await click("Inventory");
  await p.getByText("6 packs", { exact: true }).waitFor();
  await click("History");
  await click("Migration dry run · sample only");
  await p.getByText(/Market greens needs/).waitFor();
  await check();
  await click("Record purchase");
  await click("Import assistant JSON");
  await fill(
    "Assistant JSON",
    JSON.stringify({
      id: "a1",
      date: "2026-01-01",
      store: "Demo",
      lines: [
        {
          name: "Test tea",
          inventoryUnit: "box",
          purchased: 1,
          purchaseUnit: "box",
        },
      ],
    }),
  );
  await click("Review import");
  for (const box of await p.locator(".confirm-line input").all())
    await box.check();
  await click("Confirm purchase");
  await p.getByText(/Purchase recorded/).waitFor();
  await click("Inventory");
  await p.locator("summary").filter({ hasText: "Test tea" }).waitFor();
  await click("Record purchase");
  await fill("Store", "Butcher");
  await p.getByLabel("Match").selectOption("bones");
  await fill("Stock quantity (portion)", "2");
  await p.getByLabel("Different receipt packaging", { exact: false }).check();
  await fill("Purchased", "1.4");
  await p.getByLabel("Purchase unit").selectOption("kg");
  await fill("Total price", "8");
  for (const box of await p.locator(".confirm-line input").all())
    await box.check();
  await click("Confirm purchase");
  await p.getByText(/Purchase recorded/).waitFor();
  await p.reload();
  await click("Inventory");
  await p.getByText("3 portions", { exact: true }).waitFor();
  const bones = p
    .locator("details")
    .filter({
      has: p.locator("summary").filter({ hasText: "Pork neck bones" }),
    })
    .first();
  await bones.locator(":scope > summary").click();
  assert(!/kg/.test(await bones.innerText()));
  await click(
    "Use all",
    bones.locator("section").filter({ hasText: "Soup bag A" }),
  );
  await bones
    .locator(":scope > summary")
    .getByText("2 portions", { exact: true })
    .waitFor();
  await click("History");
  await p
    .locator("summary")
    .filter({ hasText: /^Butcher/ })
    .click();
  await p
    .getByText("Pork neck bones · 1.4 kg · 8.00", { exact: true })
    .waitFor();
  await click("Record purchase");
  await p.getByLabel("Match").selectOption("bones");
  await p.getByLabel("Stock quantity (portion)").waitFor();
  await check();
  console.log("PASS", url);
} finally {
  await browser.close();
}
