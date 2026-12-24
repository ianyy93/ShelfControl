import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(
    engine === chromium ? { executablePath: process.env.CHROMIUM_PATH } : {},
  );
  try {
    const p = await browser.newPage({
      viewport: { width: 320, height: 812 },
      isMobile: true,
      hasTouch: true,
    });
    p.setDefaultTimeout(15000);
    await p.goto(process.argv[2] || "http://127.0.0.1:4193/ShelfControl.html");
    const tab = (name) =>
      p.locator("nav").getByText(name, { exact: true }).click();
    const settings = async (name) => {
      await tab("Inventory");
      const entry = p
        .locator("main > details")
        .filter({ has: p.locator("summary").filter({ hasText: name }) })
        .first();
      await entry.locator(":scope > summary").click();
      return entry.locator(".suggestion-settings");
    };
    const save = async (form, name) => {
      await form.getByText("Save suggestions").click();
      await form
        .locator("xpath=..")
        .locator(":scope > summary")
        .filter({ hasText: name })
        .waitFor();
      await tab("Shopping");
    };
    const noodle = p
      .locator("main details summary")
      .filter({ hasText: "Instant noodles" });
    await noodle.filter({ hasText: "4 of 6" }).waitFor();
    let form = await settings("Instant noodles");
    const mode = () => form.getByLabel("Shopping suggestions");
    const minimum = () => form.locator("[name=reserve]");
    const rate = () => form.locator("[name=rate]");
    assert.equal(await mode().inputValue(), "reserve");
    assert.equal(await rate().isVisible(), false);
    await minimum().fill("-1");
    assert.equal(await minimum().evaluate((el) => el.checkValidity()), false);
    await minimum().fill("5");
    await form.getByText("Save suggestions").click();
    await p.getByRole("status").filter({ hasText: "Saved" }).waitFor();
    await tab("Shopping");
    await noodle.filter({ hasText: "4 of 5" }).waitFor();
    assert.equal(await noodle.count(), 1);
    form = await settings("Instant noodles");
    await mode().selectOption("manual");
    assert.equal(await form.locator("input:visible").count(), 0);
    await save(form, "Buy as needed");
    assert.equal(await noodle.count(), 0);
    form = await settings("Instant noodles");
    await mode().selectOption("weekly");
    assert.equal(await minimum().inputValue(), "5");
    assert.equal(await rate().inputValue(), "");
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await tab("Shopping");
    form = await settings("Napa cabbage");
    assert.equal(await rate().inputValue(), "2");
    await mode().selectOption("manual");
    await save(form, "Buy as needed");
    await p
      .getByText(/1 meals covered/)
      .first()
      .waitFor();
    form = await settings("Napa cabbage");
    await mode().selectOption("weekly");
    assert.equal(await rate().inputValue(), "2");
    await minimum().fill("0.5");
    await save(form, "Weekly meal plan");
    await p
      .getByText(/2 meals covered/)
      .first()
      .waitFor();
    console.log(
      "PASS",
      engine.name(),
      "manual suppression, reserve retention, weekly coverage",
    );
  } finally {
    await browser.close();
  }
}
