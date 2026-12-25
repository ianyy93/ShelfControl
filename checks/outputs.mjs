import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const p = await b.newPage({
    viewport: { width: 375, height: 812 },
    isMobile: true,
    hasTouch: true,
  });
  p.setDefaultTimeout(8000);
  const click = (text, x = p) =>
    x.getByText(text, { exact: true }).first().click();
  const match = (id) => p.getByLabel("Match").selectOption(id);
  await p.goto(process.argv[2] || "http://127.0.0.1:4193/ShelfControl.html");
  await click("Record purchase");
  await match("carrots");
  assert.equal(await p.getByLabel("Preparation").count(), 0);
  assert.equal(await p.locator(".prep:visible").count(), 0);
  await click("Optional prep");
  assert.doesNotMatch(await p.locator(".prep").innerText(), /Napa|chops/);
  await match("bones");
  await click("Pack portions");
  await p.getByText("Prepare · Pork neck bones (portion)").waitFor();
  await match("loin");
  await click("Make Pork chops");
  await p.getByText("Prepare · Pork chops (pcs)").waitFor();
  await click("Skip prep");
  await match("wagyu");
  await click("Repack this item");
  await p.getByText("Prepare · Wagyu (g)").waitFor();
  await match("carrots");
  await p.getByLabel("Store", { exact: true }).fill("Garden");
  await p.getByLabel("Stock quantity (pcs)").fill("2");
  await click("Optional prep");
  await click("Other output…");
  await p.getByLabel("Find or add output").fill("Carrot soup");
  await click("Add “Carrot soup” as a new item");
  await p.getByLabel("Output unit").selectOption("portion");
  await click("Create & select");
  await p.getByText("Prepare · Carrot soup (portion)").waitFor();
  await click("Save & process now");
  const panel = p.locator("main > section").first();
  await click("Process now · Carrots", panel);
  assert.doesNotMatch(await panel.innerText(), /Napa/);
  const quantity = panel.locator("fieldset input").first();
  assert.equal(await quantity.inputValue(), "");
  await quantity.fill("2");
  await click("Repack this item", panel);
  assert.equal(await quantity.inputValue(), "");
  await click("Other output…", panel);
  await panel.getByLabel("Find or add output").fill("Carrot soup");
  await click("Carrot soup · portion", panel);
  await quantity.fill("3");
  await panel
    .locator("summary")
    .filter({ hasText: /^location/ })
    .click();
  await panel.getByLabel("location", { exact: true }).fill("Fridge");
  await panel.getByLabel(/I verified this yield/).check();
  await click("Confirm processing", panel);
  await p.getByText(/Processed/).waitFor();
  await p.reload();
  await click("Record purchase");
  await match("carrots");
  await p.getByText("Make Carrot soup", { exact: true }).waitFor();
  assert.equal(await p.getByText("Save & process now").count(), 0);
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  console.log(
    "PASS mobile direct stock, focused shortcuts, explicit custom yield and recalled output",
  );
} finally {
  await b.close();
}
