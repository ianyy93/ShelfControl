// Test the hosted component and repository with a synthetic auth session. Never send requests outside Playwright.
import { build } from "esbuild";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const result = await build({
  stdin: {
    contents:
      'import Hosted from "./src/v2/Hosted";import {createRoot} from "react-dom/client";createRoot(document.body).render(<Hosted/>)',
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  jsx: "automatic",
  format: "esm",
  write: false,
  bundle: true,
  loader: { ".css": "empty" },
  plugins: [
    {
      name: "fixture",
      setup(b) {
        b.onResolve({ filter: /^firebase\/auth$/ }, () => ({
          path: "auth",
          namespace: "fixture",
        }));
        b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents: `
 const auth={currentUser:{uid:"tester1",getIdToken:async()=>"fixture"}}
 export const initializeAuth=()=>auth,getAuth=()=>auth,onAuthStateChanged=(_,fn)=>{fn(auth.currentUser);return ()=>{}},inMemoryPersistence={},browserPopupRedirectResolver={},GoogleAuthProvider=class{},signInWithPopup=()=>{},signOut=()=>{}
 `,
        }));
      },
    },
  ],
});
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  page.setDefaultTimeout(9000);
  const origin = "https://stage-test.example.invalid";
  const created = "h_" + "a".repeat(64),
    creates = [];
  let release;
  const hold = new Promise((r) => (release = r));
  let calls = 0;
  await page.route("**/*", async (r) => {
    const url = r.request().url();
    if (url === origin + "/")
      return r.fulfill({
        contentType: "text/html",
        body: '<body><script type="module" src="/app.js"></script></body>',
      });
    if (url === origin + "/app.js")
      return r.fulfill({
        contentType: "application/javascript",
        body: result.outputFiles[0].text,
      });
    if (url === origin + "/config.json")
      return r.fulfill({
        json: {
          projectId: "sc-stage-fixture",
          authDomain: "sc-stage-fixture.firebaseapp.com",
          apiKey: "AIza" + "x".repeat(35),
          scan: false,
        },
      });
    if (url === origin + "/api/household") {
      const body = r.request().postDataJSON();
      if (body.action === "create") {
        creates.push(body);
        if (creates.length === 1) {
          await hold;
          return r.abort();
        }
        return r.fulfill({ json: { house: created } });
      }
      if (body.action === "read")
        return r.fulfill({
          json: {
            revision: 0,
            items: [],
            history: [],
            purchases: [],
            plannedMeals: 5,
            plannedSoups: 0,
            nextShop: "2027-01-01",
          },
        });
    }
    if (
      url === origin + "/api/household" &&
      r.request().postDataJSON().action === "lists"
    ) {
      calls++;
      return calls === 1
        ? r.fulfill({
            status: 503,
            headers: { "X-Shelf-Status": "lookup-network" },
          })
        : r.fulfill({
            json: [
              { id: "house", name: "Test kitchen" },
              ...(creates.length ? [{ id: created, name: "Trial" }] : []),
            ],
          });
    }
    return r.abort();
  });
  await page.goto(origin);
  await page
    .getByText("Household refresh unavailable (lookup-network)")
    .waitFor();
  await page.getByText("Refresh households").click();
  await page.locator("option[value=house]").waitFor({ state: "attached" });
  assert.equal(calls, 2);
  assert.equal(await page.getByRole("alert").count(), 0);
  console.log(
    "PASS hosted refresh hint and recovery with fixture authentication",
  );
  await page.getByText("Household access").click();
  await page.getByLabel("New household name").fill("Trial");
  await page.getByText("Create household", { exact: true }).evaluate((b) => {
    for (let i = 0; i < 9; i++) b.click();
  });
  await page.waitForFunction(() =>
    document.querySelector("button:disabled")?.textContent.includes("Creating"),
  );
  await page.waitForTimeout(250);
  assert.equal(creates.length, 1);
  release();
  await page.getByText("Retry same creation").waitFor();
  await page.reload();
  await page.getByText("Household access").click();
  await page.getByText("Retry same creation").click();
  await page.getByText(/Created Trial/).waitFor();
  await page.getByText("Shopping", { exact: true }).first().waitFor();
  assert.deepEqual(creates[1], creates[0]);
  assert.equal(
    await page.getByLabel("Household", { exact: true }).inputValue(),
    created,
  );
  await page.getByLabel("New household name").fill("trial");
  await page.getByText("Create household", { exact: true }).click();
  await page.locator("dialog").getByText("Cancel").click();
  assert.equal(creates.length, 2);
  assert.ok(calls >= 4);
  console.log(
    "PASS nine taps, lost reply, reload retry, selected household, same-name cancellation",
  );
} finally {
  await browser.close();
}
