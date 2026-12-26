import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const open = async (name) => {
    const p = await browser.newPage({
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
    });
    p.setDefaultTimeout(12000);
    p.on("pageerror", console.error);
    await p.route("**/*", (r) =>
      ["localhost", "127.0.0.1"].includes(new URL(r.request().url()).hostname)
        ? r.continue()
        : r.abort(),
    );
    await p.goto("http://localhost:4181/");
    await p.getByText("Enter as " + name).click();
    await p.getByLabel("Household", { exact: true }).selectOption("shared");
    await p.getByText("Shopping", { exact: true }).first().waitFor();
    return p;
  };
  const [p, q] = await Promise.all([open("alice"), open("bob")]);
  const click = (page, text) =>
    page.getByText(text, { exact: true }).first().click();
  await click(q, "History");
  await click(p, "Record purchase");
  await p.getByLabel("Scan receipt photo").setInputFiles({
    name: "fixture.png",
    mimeType: "image/png",
    buffer: fs.readFileSync("public/shelf-192.png"),
  });

  await p.locator('input[value="Mock Market"]').waitFor();
  const store = "Demo " + Date.now();
  await p.getByLabel("Store", { exact: true }).fill(store);
  await p.getByLabel("Stock quantity (pcs)").fill("2");
  await p.getByLabel(/Uncertain/).uncheck();
  for (const box of await p.locator(".confirm-line input").all())
    await box.check();
  await click(p, "Confirm purchase");
  await q
    .locator("summary")
    .filter({ hasText: new RegExp("^" + store) })
    .waitFor();
  await click(q, "Inventory");
  await q.locator("summary").filter({ hasText: "Carrots" }).first().click();
  const group = q
    .locator("details.size-group")
    .filter({ hasText: /Average ≈ CAD 0.90/ })
    .first();
  if (await group.count()) await group.locator("summary").first().click();
  await q
    .getByText(/Average ≈ CAD 0.90/)
    .first()
    .waitFor();
  assert(
    await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  const manifest = await (
    await p.request.get("http://localhost:4181/manifest.json")
  ).json();
  for (const icon of [
    ...manifest.icons,
    { src: "/shelf-180.png", sizes: "180x180" },
  ]) {
    const dim = await p.evaluate(async (src) => {
      const im = new Image();
      im.src = src;
      await im.decode();
      return im.width + "x" + im.height;
    }, icon.src);
    assert.equal(dim, icon.sizes);
  }
  await click(p, "Inventory");
  await p.getByText("Review imported items").waitFor();
  await click(p, "Record purchase");
  await click(p, "Import assistant JSON");
  const raw = JSON.parse(await p.getByLabel("Assistant JSON").inputValue());
  raw.store = "Imported " + Date.now();
  raw.id = raw.store;
  await p.getByLabel("Assistant JSON").fill(JSON.stringify(raw));
  await click(p, "Review import");
  for (const box of await p.locator(".confirm-line input").all())
    await box.check();
  await click(p, "Confirm purchase");
  await click(q, "History");
  await q
    .locator("summary")
    .filter({ hasText: new RegExp("^" + raw.store) })
    .waitFor();
  const name = "Cutlets " + Date.now();
  await p.getByLabel("Store", { exact: true }).fill("Test kitchen");
  await p.getByLabel("Name", { exact: true }).fill(name);
  await p
    .getByRole("combobox", { name: "Category" })
    .selectOption("Meat & Seafood");
  await p.getByLabel("Stock quantity (pcs)").fill("9");
  await p.getByText("Repack this item", { exact: true }).click();
  for (const box of await p.locator(".confirm-line input").all())
    await box.check();
  await click(p, "Save & process now");
  const panel = p
    .locator("details")
    .filter({ has: p.getByText("Process now · " + name, { exact: true }) })
    .first();
  await click(panel, "Process now · " + name);
  for (const [j, n] of ["4", "5"].entries()) {
    if (j) await click(panel, "+ Output batch");
    const field = panel.locator("fieldset").nth(j);
    await field.locator("input").first().fill(n);
    for (const k of ["label", "location"])
      await field
        .locator("summary")
        .filter({ hasText: new RegExp("^" + k) })
        .click();
    await field.getByLabel("location", { exact: true }).fill("Freezer");
    await field.getByLabel("label", { exact: true }).fill("Pack " + j);
  }
  await click(panel, "Confirm processing");
  await p.getByText(/Processed/).waitFor();
  await click(q, "Inventory");
  const batch = (page) =>
    page
      .locator("main > details")
      .filter({ has: page.locator("summary").filter({ hasText: name }) });
  await batch(q).locator(":scope > summary").click();
  await click(batch(q), "Use portion · 5 pcs");
  await batch(p)
    .locator(":scope > summary")
    .getByText("4 pcs", { exact: true })
    .waitFor();
  console.log("PASS manual purchase, process and remote pack consumption");
  await click(p, "Sign out");
  await p.getByText("Enter as alice").waitFor();
  console.log("PASS staging UI, mocked receipt, live sync, manifest, sign-out");
} finally {
  await browser.close();
}
