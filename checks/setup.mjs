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
    const snapshot = () =>
      p.evaluate(
        () =>
          new Promise((resolve) => {
            const req = indexedDB.open("shelf-private-stock");
            req.onsuccess = () => {
              const read = req.result
                .transaction("copy")
                .objectStore("copy")
                .get(1);
              read.onsuccess = () => resolve(read.result.state);
            };
          }),
      );
    if (process.env.PREVIOUS_HTML)
      await p.route(
        url,
        (r) =>
          r.fulfill({
            path: process.env.PREVIOUS_HTML,
            contentType: "text/html",
          }),
        { times: 1 },
      );
    await p.goto(url);
    await click("History");
    await click("Test a private inventory copy");
    const items = ["Mock cans", "Open cans", "Empty cans", "Edited cans"].map(
      (name, k) => ({
        name,
        category: "pantry",
        inventoryQuantity: k === 2 ? 0 : 3,
        inventoryEntries:
          k === 2
            ? []
            : [
                {
                  quantity: 3,
                  unit: k === 3 ? "pcs" : "g",
                  amount: k === 3 ? 1 : 320,
                  isOpened: k === 1,
                  location:
                    k === 3 ? "Pantry" : k === 1 ? "Unassigned" : "Freezer",
                },
              ],
      }),
    );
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
    await entry("Mock cans").waitFor();
    const before = await snapshot();
    const file = {
      name: "test.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          format: "shelfcontrol-setup",
          version: 1,
          asOf: "2026-01-01",
          changes: before.items.map((i) => ({
            source: i.legacy,
            unit: "pcs",
            category: "Canned & Preserved Foods",
            packageLabel: "can",
            rules: i.batches.map(() => "count"),
          })),
        }),
      ),
    };
    const edit = entry("Edited cans");
    await edit.locator("summary").first().click();
    await edit.locator("input[name=amount]").first().fill("1");
    await edit.locator("button[value=consume]").first().click();
    await p.getByText(/2 pcs/).first().waitFor();
    await p.reload();
    async function load() {
      for (const s of ["History", "Review stock/units", "Load correction JSON"])
        await click(s);
      await label("Proposal file").setInputFiles(file);
    }
    await load();
    await p.getByText(/3 items · 1 need physical counts · 1 skipped/).waitFor();
    await fit();
    await click("Cancel setup");
    assert(!(await snapshot()).items.some((i) => i.setupDate));
    await label("Proposal file").setInputFiles(file);
    await click("Apply recommended setup");
    await p.getByText(/Setup saved · 3 items/).waitFor();
    await p.reload();
    await load();
    await p.getByText(/Nothing to apply/).waitFor();
    const saved = await snapshot();
    assert.deepEqual(
      saved.items.map((i) => i.legacy),
      before.items.map((i) => i.legacy),
    );
    assert.deepEqual(
      saved.items.map((i) => i.batches.map((b) => b.quantity)),
      [[3], [null], [], [2]],
    );
    await click("Inventory");
    const open = entry("Open cans");
    await open.locator("summary").first().click();
    await open.locator("input[name=amount]").first().fill("0");
    await click("Resolve", open);
    await p
      .getByText(/Physical count needed/)
      .first()
      .waitFor({ state: "hidden" });
    await p.waitForTimeout(500);
    assert.equal((await snapshot()).items[1].batches[0].quantity, 0);
    await click("History");
    await click("Inventory transfer");
    const downloading = p.waitForEvent("download");
    await click("Export current inventory");
    const path = await (await downloading).path();
    await label("Preview saved inventory").setInputFiles(path);
    await p.getByText(/Read-only copy · 4 items/).waitFor();
    assert.deepEqual(
      (await snapshot()).items,
      saved.items.map((i, j) =>
        j === 1
          ? { ...i, batches: i.batches.map((b) => ({ ...b, quantity: 0 })) }
          : i,
      ),
    );
    if (process.env.TEST_SHARED && engine === chromium) {
      const enter = async (who) => {
        const page = await b.newPage({
          viewport: { width: 375, height: 812 },
          isMobile: true,
        });
        page.setDefaultTimeout(15000);
        await page.goto("http://localhost:4181/");
        await click("Enter as " + who, page);
        await click("Household access", page);
        return page;
      };
      const a = await enter("alice");
      const creations = [];
      await a.route("**/api/household", async (route) => {
        const body = route.request().postDataJSON();
        if (body.action !== "create") return route.continue();
        creations.push(body);
        const result = await route.fetch();
        assert.equal(result.status(), 200);
        if (creations.length === 1) return route.abort();
        return route.fulfill({ response: result });
      });
      await label("New household name", a).fill("Transfer test " + Date.now());
      await click("Create household", a);
      await click("Retry same creation", a);
      const ticket = a.locator("details output").first();
      await ticket.filter({ hasText: /\S/ }).waitFor();
      const house = await ticket.innerText();
      assert.equal(await label("Household", a).inputValue(), house);
      assert.equal(creations.length, 2);
      assert.deepEqual(creations[0], creations[1]);
      console.log("PASS actual committed creation retry and auto selection");
      await label("Member ID", a).fill("bob");
      await click("Invite", a);
      await ticket.filter({ hasNotText: house }).waitFor();
      const token = await ticket.innerText();
      const other = await enter("bob");
      await label("Household ID", other).fill(house);
      await label("Invitation token", other).fill(token);
      await click("Join", other);
      await label("Household", other).selectOption(house);
      for (const page of [a, other]) await click("History", page);
      await click("Inventory transfer", a);
      await label("Preview saved inventory", a).setInputFiles(path);
      let interrupted = false;
      await a.route("**/api/household", async (route) => {
        if (
          !interrupted &&
          route.request().postDataJSON()?.command?.kind === "transfer"
        ) {
          interrupted = true;
          const r = await route.fetch();
          assert.equal(r.status(), 200);
          return route.abort();
        }
        return route.continue();
      });
      await click("Confirm import into this household", a);
      await click("Retry same action", a);
      for (const page of [a, other]) {
        await click("Count by location", page);
        await page
          .getByRole("combobox", { name: "Count location" })
          .selectOption(page === a ? "Pantry" : "Freezer");
      }
      const row = (page) =>
        page.locator("form").filter({ hasText: "Mock cans" }).first();
      const pantry = a
        .locator("form")
        .filter({ hasText: "Edited cans" })
        .first();
      await pantry.locator("input").fill("8");
      await row(other).locator("input").fill("0");
      await click("Save count", row(other));
      await a
        .getByText(/Counted Mock cans/)
        .first()
        .waitFor({ state: "attached" });
      assert.equal(await pantry.locator("input").inputValue(), "8");
      await a
        .getByRole("combobox", { name: "Count location" })
        .selectOption("Freezer");
      await row(a)
        .getByText(/Counted 0 pcs/)
        .waitFor();
      console.log("PASS interrupted import retry and second device count");
      const qty = row(a).locator("input");
      await qty.fill("6");
      let release, signal;
      const held = new Promise((r) => (release = r)),
        arrived = new Promise((r) => (signal = r));
      let conflict;
      await a.route("**/api/household", async (route) => {
        if (
          route.request().postDataJSON()?.command?.kind !== "physical" ||
          conflict
        )
          return route.fallback();
        signal();
        await held;
        const response = await route.fetch();
        conflict = response.status();
        return route.fulfill({ response });
      });
      await click("Save count", row(a));
      await arrived;
      await row(other).locator("input").fill("4");
      await click("Save count", row(other));
      await row(other)
        .getByText(/Counted 4 pcs/)
        .waitFor();
      release();
      await row(a).getByText("Review count").waitFor();
      await a.waitForTimeout(600);
      assert.equal(conflict, 409);
      assert.equal(await qty.inputValue(), "6");
      await click("Review count", row(a));
      await click("Cancel", a.locator("dialog"));
      assert.equal(await qty.inputValue(), "6");
      await click("Review count", row(a));
      await click("Confirm updated count", a);
      await row(other)
        .getByText(/Counted 6 pcs/)
        .waitFor();
      await a
        .getByRole("combobox", { name: "Count location" })
        .selectOption("Unassigned");
      await a.getByText(/Listed batches counted · 0\/1/).waitFor();
      await click("Record found stock", a);
      const form = a.locator("form").filter({ hasText: "Review found stock" });
      const picker = a.getByRole("combobox", { name: "Existing item" });
      await picker.selectOption({ index: 1 });
      await form.getByText(/Brand & size/).click();
      await form.getByLabel("Brand", { exact: true }).fill("Trial Brand");
      await form.locator("[name=quantity]").fill("2");
      await form.locator("[name=location]").fill("Freezer");
      await form.locator("[name=expiry]").fill("2029-02-01");
      await click("Review found stock", form);
      await click("Confirm found stock", a);
      await other.getByText(/Listed batches counted · 2\/2/).waitFor();
      await other
        .getByText(/Trial Brand.*2029-02-01.*Counted 2 pcs/)
        .first()
        .waitFor();
      console.log(
        "PASS remote draft, real 409, reconfirm, unassigned and found variant sync",
      );
    }
    console.log(engine.name(), "setup OK");
  } finally {
    await b.close();
  }
}
