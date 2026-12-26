import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
const url = "http://127.0.0.1:4193/ShelfControl.html";
for (const engine of [chromium, webkit]) {
  const b = await engine.launch(
    engine === chromium ? { executablePath: process.env.CHROMIUM_PATH } : {},
  );
  try {
    const p = await b.newPage({
      viewport: { width: 355, height: 812 },
      isMobile: true,
      hasTouch: true,
    });
    p.setDefaultTimeout(20000);
    const click = (s, r = p) => r.getByText(s, { exact: true }).first().click();
    const label = (s, r = p) => r.getByLabel(s, { exact: true });
    const fit = async () =>
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
    const entry = (s) =>
      p.locator(".stock-entry").filter({ hasText: s }).first();
    await p.goto(url);
    await click("Inventory");
    const pork = entry("Pork chops");
    assert.match(
      await pork.locator("summary").first().innerText(),
      /2 portions\s*\(9 pcs\)/,
    );
    await pork.locator("summary").first().click();
    await click("Use portion · 5 pcs", pork);
    await pork
      .getByText(/1 portion \(4 pcs\)/)
      .first()
      .waitFor();
    await click("History");
    await click("Test a private inventory copy");
    const items = [
      "Test tins",
      "Other tins",
      "Opened tins",
      "Demo noodles",
    ].map((name, j) => ({
      name,
      category: "pantry",
      inventoryQuantity: 10,
      inventoryEntries: [425, 180].map((amount, k) => ({
        quantity: 5,
        amount,
        unit: "g",
        location: "Shelf",
        isOpened: j === 2 && k === 0,
      })),
    }));
    items[3] = {
      name: "Demo noodles",
      category: "noodles",
      inventoryQuantity: 1,
      inventoryEntries: [
        { quantity: 1, amount: 1, unit: "pcs", location: "Shelf" },
      ],
    };
    await label("Paste inventory JSON").fill(
      JSON.stringify({
        format: "shelfcontrol-legacy-inventory",
        version: 1,
        items,
      }),
    );
    for (const t of [
      "Review pasted JSON",
      "Select all 4 items",
      "Review selection",
      "Start private test",
    ])
      await click(t);
    await entry("Test tins").waitFor();
    const review = async () => {
      await click("History");
      await click("Review stock/units");
      await click("Load correction JSON");
    };
    await review();
    const draft = {
      format: "shelfcontrol-stock-review",
      version: 1,
      changes: items
        .slice(0, 3)
        .map((source) => ({
          source,
          category: "Canned & Preserved Foods",
          unit: "pcs",
          packageLabel: "can",
          batches: ["packages", "packages"],
        })),
    };
    const file = {
      name: "counts.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(draft)),
    };
    const preview = p.getByRole("button", { name: "Preview corrections" });
    for (let j = 0; j < 2; j++) {
      await label("Proposal file").setInputFiles(file);
      await p.getByText(/3 proposals · 0 skipped/).waitFor();
      assert(await preview.isDisabled());
      assert.equal(await label("Proposal file").inputValue(), "");
    }
    await label("Paste proposal").fill("bad");
    await preview.click();
    await p.getByText(/Existing suggestions kept/).waitFor();
    await click("Review together · 2");
    await fit();
    await p.reload();
    await p.getByText("PRIVATE COPY · Local").waitFor();
    await review();
    await click("Review together · 2");
    await p.getByLabel(/Other tins ·/).uncheck();
    await click("I checked these 1 items");
    await click("Cancel");
    await click("I checked these 1 items");
    await click("Apply verified group");
    await p.getByText("Group saved").waitFor();
    await p.reload();
    await entry("Test tins").getByText("10 pcs", { exact: true }).waitFor();
    await review();
    await p.getByText("Review together · 1").waitFor();
    await click("Check individually");
    await p
      .getByText("Opened tins", { exact: false })
      .first()
      .waitFor({ state: "attached" });
    assert.equal(
      await label("Confirmed amount (pcs)").first().inputValue(),
      "",
    );
    await fit();
    console.log(
      "PASS",
      engine.name(),
      "group opt-out, file retry, bad paste, reload, opened excluded, portion use",
    );
    await click("Record purchase");
    await label("Store").fill("Demo");
    await p.getByLabel("Match").selectOption({ label: "Demo noodles" });
    await click("3-pack");
    await click("+ Another bag size");
    await p.getByText("5-pack", { exact: true }).last().click();
    await p.getByText(/8 pcs total/).waitFor();
    await click("Confirm purchase");
    await p.getByText(/Purchase recorded/).waitFor();
    await click("Inventory");
    await entry("Demo noodles").getByText("9 pcs", { exact: true }).waitFor();
    console.log("PASS", engine.name(), "one existing + three + five pcs");
  } finally {
    await b.close();
  }
}
