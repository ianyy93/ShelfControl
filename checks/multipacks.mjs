import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const p = await browser.newPage({
    viewport: { width: 375, height: 812 },
    isMobile: true,
    hasTouch: true,
  });
  p.setDefaultTimeout(8000);
  const click = (t, page = p) =>
    page.getByText(t, { exact: true }).first().click();
  const fill = (t, v, page = p) => page.getByLabel(t, { exact: true }).fill(v);
  const noodles = p
    .locator("details")
    .filter({
      has: p.locator("summary").filter({ hasText: "Instant noodles" }),
    })
    .first();
  const begin = async (store) => {
    await click("Record purchase");
    await fill("Store", store);
    await p.getByLabel("Match").selectOption("noodles");
  };
  const save = async () => {
    await click("Confirm purchase");
    await p.getByText(/Purchase recorded/).waitFor();
  };
  const url = process.argv[2] || "http://localhost:4173";
  await p.goto(url);
  await click("Inventory");
  await p.getByLabel("Show out of stock").check();
  await noodles.locator(":scope > summary").click();
  await click("Use all", noodles);
  await noodles.getByText("0 packs", { exact: true }).waitFor();
  await begin("Mixed bags");
  await click("3-pack");
  await fill("Total price", "2.75");
  await click("+ Another bag size");
  const second = p.locator("main section").last();
  assert.equal(await second.getByLabel("Packs per bag").inputValue(), "");
  await click("5-pack", second);
  await fill("Total price", "4.50", second);
  await second.getByText("1 × 5 = 5 individual packs").waitFor();
  await second.getByText("Instant noodles · 8 packs total").waitFor();
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await save();
  await click("Inventory");
  await noodles.locator(":scope > summary").click();
  await noodles.getByText("8 packs", { exact: true }).waitFor();
  const first = noodles.locator("section").first();
  await click("Use 1 pack", first);
  await noodles.getByText("7 packs", { exact: true }).waitFor();
  await click("History");
  await p
    .locator("summary")
    .filter({ hasText: /^Mixed bags/ })
    .click();
  await p.getByText(/1 bag × 3 packs = 3 packs · 2.75/).waitFor();
  await p.getByText(/1 bag × 5 packs = 5 packs · 4.50/).waitFor();
  await begin("Custom");
  await click("4-pack");
  await fill("Bags purchased", "2");
  await p.getByText("2 × 4 = 8 individual packs").waitFor();
  await fill("Packs per bag", "6");
  await p.getByText("2 × 6 = 12 individual packs").waitFor();
  await save();
  await p.reload();
  await begin("Counted");
  await p.getByText("6-pack", { exact: true }).waitFor();
  assert.equal(await p.getByLabel("Stock quantity (pack)").inputValue(), "");
  await click("6-pack");
  await click("Enter actual total");
  await fill("Stock quantity (pack)", "4");
  await save();
  await begin("Uncounted");
  await click("Other size");
  await save();
  await click("Inventory");
  await noodles.getByText("23 packs + unknown", { exact: true }).waitFor();
  console.log("PASS multipacks", url);
} finally {
  await browser.close();
}
