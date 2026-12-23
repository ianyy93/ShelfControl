import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await b.newPage({
    viewport: { width: 375, height: 812 },
    isMobile: true,
    hasTouch: true,
  });
  page.setDefaultTimeout(8000);
  await page.addInitScript(() => {
    window.confirm = () => {
      throw Error("native confirm blocked");
    };
  });
  const url = process.argv[2] || "http://127.0.0.1:4193/ShelfControl.html";
  const host = new URL("/embed", url).href;
  await page.route(host, (r) =>
    r.fulfill({ contentType: "text/html", body: "<html></html>" }),
  );
  await page.goto(host);
  await page.setContent(
    '<iframe width="355" height="780" sandbox="allow-scripts allow-same-origin" src="' +
      url +
      '"></iframe>',
  );
  const p = page.frameLocator("iframe");
  const click = (t) => p.getByText(t, { exact: true }).first().click();
  const stock = (t) =>
    p
      .locator("main > details > summary")
      .filter({ hasText: "Pork chops" })
      .getByText(t, { exact: true })
      .waitFor();
  await click("Inventory");
  await stock("9 pcs");
  await p
    .locator("main > details > summary")
    .filter({ hasText: "Pork chops" })
    .click();
  await click("Use whole pack · 5 pcs");
  await stock("4 pcs");
  await click("History");
  await click("Reset sample");
  await click("Cancel");
  await click("Inventory");
  await stock("4 pcs");
  await click("History");
  await click("Reset sample");
  await click("Restore sample");
  await p.getByRole("status").filter({ hasText: "Sample restored" }).waitFor();
  await stock("9 pcs");
  await page.locator("iframe").evaluate((f) => (f.src = f.src));
  await p.getByRole("heading", { name: "Shopping", exact: true }).waitFor();
  await click("Inventory");
  await stock("9 pcs");
  await click("Record purchase");
  await p.getByLabel("Name", { exact: true }).fill("Oats");
  const header = p.locator(".line > summary");
  await header.click();
  assert(await p.getByLabel("Name", { exact: true }).isHidden());
  await header.press("Enter");
  assert.equal(
    await p.getByLabel("Name", { exact: true }).inputValue(),
    "Oats",
  );
  const box = p.locator("input[type=checkbox]:visible").first();
  assert(
    await box.evaluate((x) => {
      const a = x.getBoundingClientRect(),
        z = x.closest("label").getBoundingClientRect();
      return (
        a.width === 22 &&
        a.height === 22 &&
        z.height >= 44 &&
        Math.abs(a.y + 11 - z.y - z.height / 2) < 1 &&
        document.documentElement.scrollWidth <= innerWidth
      );
    }),
  );
  console.log(
    "PASS embedded mobile cancel, restore, reload, collapse, checkbox",
  );
} finally {
  await b.close();
}
