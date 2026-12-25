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
  const click = (text, x = p) =>
    x.getByText(text, { exact: true }).first().click();
  const fill = (text, v, x = p) => x.getByLabel(text, { exact: true }).fill(v);
  const item = (name) =>
    p
      .locator("main > details")
      .filter({ has: p.locator("summary").filter({ hasText: name }) })
      .first();
  const expand = async (name) => {
    const x = item(name);
    await x.locator(":scope > summary").click();
    return x;
  };
  const total = (x, t) =>
    x.locator(":scope > summary").getByText(t, { exact: true }).waitFor();
  await p.goto(process.argv[2] || "http://localhost:4173/ShelfControl.html");
  await click("Inventory");
  await p.getByLabel("Show out of stock").check();
  const pork = await expand("Pork chops");
  await click("Use whole pack · 5 pcs", pork);
  await total(pork, "4 pcs");
  await click("Use whole pack · 4 pcs", pork);
  await total(pork, "0 pcs");
  const carrots = await expand("Carrots");
  await click("Use 1 pc", carrots);
  await total(carrots, "1 pcs");
  const bones = await expand("Pork neck bones");
  await click("Use 1 portion", bones);
  await total(bones, "0 portions");
  await click("Record purchase");
  await fill("Store", "Demo");
  await fill("Name", "Purple millet");
  await p.getByLabel("Inventory unit").selectOption("g");
  await p
    .getByRole("combobox", { name: "Default consume" })
    .selectOption("whole");
  await fill("Stock quantity (g)", "600");
  await p.getByText("Optional prep").click();
  await p.getByText("Repack this item", { exact: true }).click();
  for (const box of await p.locator(".confirm-line input").all())
    await box.check();
  await click("Save & process now");
  const panel = p.locator("main > section").first();
  await click("Process now · Purple millet", panel);
  for (const [j, q] of ["200", "400"].entries()) {
    if (j) await click("+ Output batch", panel);
    const f = panel.locator("fieldset").nth(j);
    await f.locator("input").first().fill(q);
    for (const k of ["label", "location"])
      await f
        .locator("summary")
        .filter({ hasText: new RegExp("^" + k) })
        .click();
    await fill("label", "Jar " + j, f);
    await fill("location", "Pantry", f);
  }
  await click("Confirm processing", panel);
  await p.getByText(/Processed/).waitFor();
  await p.reload();
  await click("Inventory");
  const grain = await expand("Purple millet");
  await total(grain, "600 g");
  await click("Use whole pack · 200 g", grain);
  await total(grain, "400 g");
  await fill("Amount (g)", "50", grain);
  await click("Consume", grain);
  await total(grain, "350 g");
  await grain.locator("summary").filter({ hasText: "Default consume" }).click();
  await grain
    .getByRole("combobox", { name: "Default consume" })
    .selectOption("fixed");
  await fill("Default amount (g)", "75", grain);
  await click("Save default", grain);
  await click("Use 75 g", grain);
  await total(grain, "275 g");
  await grain.locator("summary").filter({ hasText: "Default consume" }).click();
  await grain
    .getByRole("combobox", { name: "Default consume" })
    .selectOption("manual");
  await click("Save default", grain);
  await grain
    .locator("summary")
    .filter({ hasText: "Default consume · manual" })
    .waitFor();
  assert.equal(await grain.getByText("Use 75 g").count(), 0);
  await fill("Amount (g)", "25", grain);
  await click("Consume", grain);
  await total(grain, "250 g");
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  console.log("PASS item defaults and full cycle");
} finally {
  await browser.close();
}
