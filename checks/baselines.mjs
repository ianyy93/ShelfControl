import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import sharp from "sharp";
const url = process.argv[2] || "http://127.0.0.1:4193/ShelfControl.html";
for (const engine of [webkit, chromium]) {
  const browser = await engine.launch(
    engine === chromium ? { executablePath: process.env.CHROMIUM_PATH } : {},
  );
  try {
    for (const width of [320, 375, 390, 430]) {
      const p = await browser.newPage({
        viewport: { width, height: 812 },
        isMobile: true,
        hasTouch: true,
      });
      p.setDefaultTimeout(6500);
      await p.goto(url);
      await p.locator(".meal-plan > summary").click();
      await p.locator(".hero").waitFor();
      // Compare rendered glyphs, not just control bounding boxes.
      async function check(fields) {
        await fields[0].evaluate((el) =>
          el.scrollIntoView({ block: "center" }),
        );
        const data = await sharp(await p.screenshot())
          .removeAlpha()
          .raw()
          .toBuffer();
        const centers = [];
        for (const field of fields) {
          const { x, y, width: w, height: h } = await field.boundingBox();
          const rows = [];
          for (let j = Math.ceil(y + 3); j < y + h - 3; j++) {
            for (let i = Math.ceil(x + 5); i < x + w - 22; i++) {
              if (data[(j * width + i) * 3 + 1] < 145) {
                rows.push(j);
                break;
              }
            }
          }
          assert(
            rows.length > 5,
            "missing text in " +
              (await field.evaluate((e) => e.outerHTML.slice(0, 70))),
          );
          centers.push((rows[0] + rows.at(-1) + 1) / 2 - y - h / 2);
        }
        console.log(engine.name(), width, centers);
        assert(centers.every((c) => Math.abs(c) <= 2.5));
        if (fields.length !== 3) assert(Math.abs(centers[0] - centers[1]) <= 2);
      }
      if (process.env.CAPTURE && width === 375)
        await p.screenshot({ path: "/tmp/" + engine.name() + "-plan.png" });
      await check(await p.locator(".hero input,.hero button").all());
      await check(
        await p
          .locator(".list-add select,.list-add input,.list-add button")
          .all(),
      );
      const offsets = await p.locator("nav button").evaluateAll((buttons) =>
        buttons.map((b) => {
          const range = document.createRange();
          range.selectNodeContents(b.lastChild);
          return [
            b.querySelector("svg").getBoundingClientRect().top,
            range.getClientRects()[0].top,
          ];
        }),
      );
      for (const offset of offsets) assert.deepEqual(offset, offsets[0]);
      await p.getByText("Record purchase", { exact: true }).click();
      await p.getByLabel("Store", { exact: true }).fill("Market");
      await p.getByLabel("Date", { exact: true }).fill("2026-12-31");
      await p.getByLabel("Store", { exact: true }).evaluate((el) => el.blur());
      await check([
        p.getByLabel("Date", { exact: true }),
        p.getByLabel("Store", { exact: true }),
      ]);
      await p.close();
    }
  } finally {
    await browser.close();
  }
}
