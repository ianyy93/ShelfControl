import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
const browser =
  process.env.ENGINE === "webkit"
    ? await webkit.launch()
    : await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH,
      });
try {
  const p = await browser.newPage({
    viewport: { width: 375, height: 812 },
    isMobile: true,
    hasTouch: true,
  });
  p.setDefaultTimeout(25000);
  const click = (t, x = p) => x.getByText(t, { exact: true }).first().click();
  const fill = (t, v, x = p) => x.getByLabel(t, { exact: true }).fill(v);
  await p.goto(process.argv[2] || "http://localhost:4173/ShelfControl.html");
  await click("Record purchase");
  await click("Try carrots, loin & Wagyu");
  await click("Printed price & discount");
  await p
    .getByText(/Average ≈ CAD 0.90/)
    .first()
    .waitFor();
  for (const box of await p.locator(".confirm-line input").all())
    await box.check();
  await click("Confirm purchase");
  await p.getByText(/Purchase recorded/).waitFor();
  await click("Inventory");
  for (const [name, values] of [
    ["Whole pork loin", [4, 5, 5]],
    ["Wagyu", [250, 300, 250]],
  ]) {
    const panel = p
      .locator("section")
      .first()
      .locator("details")
      .filter({ hasText: "Process now · " + name })
      .first();
    await click("Process now · " + name, panel);
    for (const [j, q] of values.entries()) {
      if (j) await click("+ Output batch", panel);
      const f = panel.locator("fieldset").nth(j);
      await f.locator("input").first().fill(String(q));
      await f
        .locator("summary")
        .filter({ hasText: /^label/ })
        .click();
      await f
        .locator("summary")
        .filter({ hasText: /^location/ })
        .click();
      await fill("label", "Bag " + j, f);
      await fill("location", j ? "Freezer" : "Fridge", f);
    }
    if (name === "Whole pork loin") {
      const box = panel.getByLabel(/I verified this yield/);
      const submit = panel.getByText("Confirm processing", { exact: true });
      const q = panel.locator("fieldset input").first();
      for (const v of ["989", "489", "4"]) {
        await q.fill(v);
        if (!(await submit.isDisabled())) throw Error("Silent yield");
        await box.check();
        assert(await submit.isEnabled());
      }
      await panel.getByText(/171.43 g per piece/).waitFor();
    }
    await click("Confirm processing", panel);
    await p.getByText(/Processed/).waitFor();
  }
  await p.getByText("23 pcs", { exact: true }).waitFor();
  const meat = p
    .locator("main > details")
    .filter({ has: p.locator("summary").filter({ hasText: "Wagyu" }) });
  await meat.locator(":scope > summary").click();
  await click("Use whole pack · 300 g", meat);
  await p.getByText("500 g", { exact: true }).waitFor();
  await click("Use whole pack · 250 g", meat);
  await meat
    .locator(":scope > summary")
    .getByText("250 g", { exact: true })
    .waitFor();
  await click("Record purchase");
  await fill("Store", "Demo");
  await p.getByLabel("Match").selectOption("noodles");
  await click("3-pack");
  await click("Barcode & product");
  await fill("UPC-A or EAN", "036000291452");
  await click("Look up");
  await fill("Variant & size", "Spicy trio");
  await fill("Store receipt alias", "NDL03");
  for (const box of await p.locator(".confirm-line input").all())
    await box.check();
  await click("Confirm purchase");
  await p.getByText(/Purchase recorded/).waitFor();
  await click("Inventory");
  await click("Barcode & product");
  await fill("UPC-A or EAN", "0036000291452");
  await click("Look up");
  await click("List Spicy trio");
  await p.getByText(/Saved/).waitFor();
  await p.getByText(/Use 1 pack ·/).click();
  await click("Confirm");
  await p.getByText("6 packs", { exact: true }).waitFor();
  await click("Shopping");
  await p.getByText(/Instant noodles Spicy trio/).waitFor();
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  console.log("PASS processing and catalogue");
} finally {
  await browser.close();
}
