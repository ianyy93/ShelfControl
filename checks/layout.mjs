import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
const engine = process.env.ENGINE === "webkit" ? webkit : chromium;
const browser = await engine.launch(
  engine === chromium ? { executablePath: process.env.CHROMIUM_PATH } : {},
);
try {
  for (const width of [320, 375, 390, 430, 768]) {
    const p = await browser.newPage({
      viewport: { width, height: width === 320 ? 568 : 812 },
      isMobile: true,
      hasTouch: true,
    });
    p.setDefaultTimeout(6000);
    await p.goto(process.argv[2] || "http://127.0.0.1:4193/ShelfControl.html");
    const click = (t) => p.getByText(t, { exact: true }).first().click();
    const check = async () =>
      assert.deepEqual(
        await p.evaluate(() => {
          const errors = [];
          if (document.documentElement.scrollWidth > innerWidth)
            errors.push("overflow");
          for (const el of document.querySelectorAll(
            "button, input, select, summary,textarea",
          )) {
            const r = el.getBoundingClientRect();
            if (!r.width || el.type === "hidden") continue;
            if (
              r.left < -0.5 ||
              r.right > innerWidth + 0.5 ||
              (r.height < 43.9 && el.type !== "checkbox")
            )
              errors.push([
                el.outerHTML.slice(0, 80),
                r.left,
                r.right,
                r.height,
              ]);
          }
          return errors;
        }),
        [],
      );
    await p.locator(".meal-plan > summary").click();
    await p.locator(".hero").waitFor();
    await check();
    for (const selector of [".hero", ".list-add"]) {
      const boxes = await p
        .locator(selector + " :is(input,select,button)")
        .evaluateAll((els) =>
          els.map((el) => el.getBoundingClientRect().toJSON()),
        );
      for (const [i, a] of boxes.entries()) {
        assert.equal(a.height, 44);
        for (const b of boxes.slice(i + 1)) {
          if (a.bottom <= b.top || b.bottom <= a.top) continue;
          assert.equal(a.top, b.top);
          assert(a.right <= b.left || b.right <= a.left);
        }
      }
    }
    const scroll = async (el, delta = 0) => {
      await el.evaluate(
        (e, n) => scrollBy(0, e.getBoundingClientRect().top + n),
        delta,
      );
      await p.waitForTimeout(90);
    };
    const top = async (el, y) => {
      const r = await el.boundingBox();
      assert(Math.abs(r.y - y) < 1, JSON.stringify({ width, y, r }));
    };
    const h = p.locator("h1");
    const group = p.locator(".group").first();
    await group.locator("details").last().locator("summary").first().click();
    await scroll(group, 20);
    await top(h, 0);
    await top(group.locator("h2"), 44);
    await click("Inventory");
    const entries = p.locator("main > details");
    const first = entries.first().locator(":scope > summary");
    const second = entries.nth(1).locator(":scope > summary");
    await first.click();
    await check();
    await scroll(entries.first(), 160);
    await top(h, 0);
    await top(first, 44);
    await second.evaluate((e) => e.click());
    await scroll(entries.nth(1), 90);
    await top(second, 44);
    assert((await first.boundingBox()).y < 0);
    await second.click();
    assert(!(await entries.nth(1).evaluate((e) => e.open)));
    await click("Record purchase");
    await click("Try carrots, loin & Wagyu");
    await check();
    const line = p.locator(".line").first();
    await scroll(line, 80);
    await top(line.locator(":scope > summary"), 44);
    await click("Confirm purchase");
    await p.getByText(/Purchase recorded/).waitFor();
    await click("History");
    const receipt = p.locator(".group details").first();
    await receipt.locator("summary").click();
    await scroll(receipt, 180);
    await top(h, 0);
    await top(p.locator("h2").first(), 44);
    await top(receipt.locator("summary"), 78);
    await check();
    console.log("PASS", engine.name(), width);
    await p.close();
  }
} finally {
  await browser.close();
}
