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
  let calls = 0;
  await page.route("**/*", (r) => {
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
        : r.fulfill({ json: [{ id: "house", name: "Test kitchen" }] });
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
} finally {
  await browser.close();
}
