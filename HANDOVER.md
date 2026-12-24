# ShelfControl v2 — development handover

**Status as of 2026-12-24:** The product requirements and strictly no-cost architecture are agreed. A functional synthetic preview and a locally tested backend exist. **No live app, inventory, production Firebase project, billing or main branch has been changed.** This is a handover for continued development, not authority to deploy or migrate production.

## 1. Start here

- Repository: `ianyy93/ShelfControl`.
- Continue from `shelfcontrol-v2-staging`. Last tested code: `6f851c1499ebd24dd9d67d2480d574407b68a0e8`. This handover is a documentation-only commit after that code checkpoint.
- `shelfcontrol-v2-review` at `218350b1b4e32a0350e38c49b7222ba2af5752c6` is the standalone synthetic preview, not production or a replacement for shared storage.
- `main` is the original live app. Preserve it until explicit production release approval.
- Read [FREE.md](FREE.md) first (chosen target), [STAGING.md](STAGING.md) for local Firebase rehearsal and migration/recovery details, [HOSTING.md](HOSTING.md) for the earlier Node hosting experiment (not the chosen route), and [REVIEW.md](https://github.com/ianyy93/ShelfControl/blob/shelfcontrol-v2-review/REVIEW.md) for interactive preview examples.

Keep one engineering agent active on the repository at a time. Inspect existing code and diffs before making changes. Reuse the implemented domain engine; do not restart the project. Keep new changes on the staging branch, test through the mobile UI, and record decisions and commits here. Report anything unverified truthfully.

## 2. Confirmed architecture and constraints

**Cloudflare Workers Free + private D1 Free database for inventory + Firebase Spark Google authentication.** No paid service, billing activation, paid model API usage, or always-on local computer. No Admin SDK/service account secrets in browser or Worker source. The Node Admin SDK alternative failed Worker startup; directly granting clients Firestore write access to serialized state would allow bypassing central command validation. The earlier Node/Firestore approach is preserved separately for comparison, not the deployment target.

Keep inventory authoritative in ShelfControl, not in an assistant's chat history. The Worker authenticates users, checks household membership and validates commands; D1 mutations are transactional and use operation keys/revisions. The candidate uses bounded state chunks, not a fully normalized SQL redesign. Read FREE.md for exact limits and caveats; verify hosted quota, CPU and authentication before relying on it. Use revision checks instead of downloading full state when unchanged; preserve all history. The existing live Firestore data is still authoritative until a separately approved, reconciled migration.

Gemini is disabled for the strictly free staging candidate. Do not silently remove receipt scanning from the existing app, or send identifiable receipts to an unpaid API. Google unpaid Gemini terms have data-use restrictions and free quotas are not a privacy guarantee. Evaluate a genuinely no-cost, privacy-preserving scanner or local text-to-draft option separately. Manual/barcode/structured receipt entry must keep working regardless of model availability.

No secrets, actual household records, receipt images, Google IDs, tokens, production data or private preview URLs belong in commits. Use synthetic fixtures until the owner separately approves a read-only backup/dry-run or a hosted pilot. Keep account tier/budget verification fail-closed. Do not create paid resources, weaken security, enable billing or modify production to make tests pass.

## 3. Product specification (approved, preserve behavior)

### Inventory and purchases
- One canonical inventory unit per item, independent of the retail purchase unit and price basis. Consumption is an action on that unit, not a second mandatory inventory unit. Standard grouped dropdowns for mass (g/kg/lb/oz), volume (mL/L), counts and packages; compatible mass/volume conversions are automatic, variable conversions require confirmation; never invent piece counts or weights. An ounce is mass, not fluid ounce.
- A new item follows the same simple framework: name/category, canonical unit, default consume action/amount, optional replenishment policy, variants and aliases. Allow user overrides; validate unit changes when stock/history/list/targets are linked. Keep entries collapsible and checkboxes/touch controls aligned.
- Unified Record Purchase accepts manual lines, a reviewable receipt-scan draft, or structured assistant-import draft. Store store/date, retail product/variant/alias/barcode where supplied, sold quantity/unit, printed unit price and its price basis (independent of sold and stock units), net line total/discount/currency, and confirmed stock quantity. Preserve printed vs derived prices; check rounding and flag unresolved arithmetic. Price history must not change when stock is consumed or repacked. Missing quantity is unresolved, not zero or guessed. Only confirmed drafts mutate stock; use deduplication, idempotency, revision checks and a visible history.
- Optional **Process** step transforms purchased stock into labelled storage batches with parent/receipt provenance, location/expiry, costs and waste; support partial inputs, same-item repacks and different output products. Compatible units must balance; yield conversion needs human confirmation. Unprocessed/ambiguous purchases stay pending and do not count as ready coverage.
- Default consumption: fixed amount (e.g. one instant noodle packet or one soup portion), whole selected prepared pack, or manual quantity. Allow partial override. Different packs can have different piece counts or weights; consuming a whole pack deducts exactly that batch's remainder, not an assumed amount. Never auto-select a batch. Prioritize ready earliest-expiry batches, distinguish reserved/expired/pending stock.
- Barcode lookup identifies a saved household product variant or packaging and can suggest common pack sizes, match receipt aliases, add to a shopping list or support a confirmed consumption. Standard UPC/EAN support, manual fallback when camera/BarcodeDetector unavailable. Do not infer price, expiry or pack size from an unknown barcode; no paid external catalog.

### Concrete acceptance examples (synthetic)
1. Two bags of instant noodles, one 3-pack and one 5-pack, add eight individual packs. Use 1 pack reduces stock by one. Common bag sizes 3/4/5; custom/unknown sizes allowed.
2. A tray of nine chops can become labelled packs of four and five; a whole-pack consume deducts the actual four or five. A 2.4 kg pork loin can be processed into fourteen pieces in 4/5/5 packs, retaining actual input and yield. Do not infer chops from weight.
3. An 800 g package of sliced meat can become packs of 250/300/250 g. Store each separately; preserve exact amounts/cost. Soup bones normally use portions, one prep bag per portion, not number of bones.
4. A carrot receipt shows 0.6 kg at CAD 2.99/kg, net total CAD 1.79; confirmation determines two pieces for use in soup. Keep printed kg price and quantity; CAD 0.90/piece is a derived average. Do not infer number from receipt weight.
5. Vegetables are normally stored whole/as purchased and cut as needed; fractional consumption or reasonable manual estimates are appropriate, not mandatory preparation into portions.

### Categories and replenishment
Use Vegetables; Fruits; Meat & Seafood; Dairy & Eggs; Frozen Entrées & Prepared Meals (not raw meat in a freezer); Noodles & Dry Staples; Canned & Preserved Foods; Seasonings & Sauces; Beverages; Snacks & Treats; Household; Dog Supplies; Other. Soup is a planned-use ingredient tag/reservation (mix of vegetables and proteins), not a duplicate physical product category.

Plan a weekly shop around configurable household meal coverage (example: five cooking meals per week), not five portions of every vegetable. Explain gaps and prioritize soon-to-expire stock. Meat and soup planned meals can use ready packages and portions. Instant noodles/canned foods and frozen prepared meals use reserves/expiry strategies; other staples use minimum/target stock only when appropriate. An out-of-stock item does not automatically become a purchase need. Keep replenishment suggestions and intentional shopping-list items separate; user confirms all purchases.

### UI and receipt workflow
Mobile-first, minimal steps, no redundant local OCR text panel below Scan Receipt. Scan remains an input to the same structured review as manual/assistant entry, not a separate inventory mutation. Remove clutter, preserve the app icon and install metadata, and test iPhone home-screen installation rather than relying on desktop emulation. Synthetic preview reset clears only synthetic browser-local IndexedDB after an in-app confirmation.

## 4. Assistant interoperability (next stage, not already connected)

A future secure assistant integration should expose narrowly scoped, authenticated household reads (ready stock, expiry, shopping gaps) and draft/confirm commands with precise quantities, revisions and idempotency. Assistants cannot write arbitrary stock snapshots, bypass validation, use shared owner credentials or silently make purchases. Use user-approved access, per-assistant scoped authorization and revocation; no unauthenticated external endpoint, public tokens or secrets in source.

Design for assistant-independence, using existing structured purchase and review mechanisms. Muse may coordinate recipes/meal plans across invited agent accounts and send a normalized ingredient demand list; availability and capabilities must be verified in those accounts. A proposed shared plan contains meal, servings, ingredients, quantity/units and intended date; reconcile against ShelfControl available stock and expiry, then offer consolidated shopping suggestions. Do not duplicate the inventory database inside Muse or share personal messages. Read-only check and draft import are the first useful integrations; no live assistant access is currently implemented. Existing ChatGPT plugin lab is fictional/sample-only, not a live connection.

## 5. Verified state vs next work

Review branch: 88 tests, TypeScript, lint, production build and five mobile browser workflows passed. Separate staging candidate: 97 tests, typecheck/scoped lint, Worker startup and invalid-token denial, D1 household isolation/member removal, simultaneous edits, idempotency, purchase provenance and migration rollback with fixtures, Firebase emulators and browser workflows passed. Mock receipt contract only; actual Google login, account revocation, cloud CPU, external scanner, physical iPhone camera/PWA and live data migration have NOT been verified.

Use exact test/setup commands in FREE.md and STAGING.md; reproduce them first with locked dependencies. Current free target needs genuine Google auth lookup field/revocation validation and hosted 10 ms CPU headroom. Local emulation is not proof. Do not deploy emulator/demo identities or fixture-only test routes. There is no implemented live Firestore-to-D1 migration command.

## 6. Release sequence and acceptance gates

1. **Local baseline:** reproduce tests on the staging branch, inspect v1/v2 schema compatibility without accessing production. Fix regressions; verify synthetic examples above and all previously shipped mobile workflows.
2. **Isolated hosted pilot:** request separate approval for only verified free-tier Cloudflare/D1 and Spark resources, private access and synthetic data. Verify tier and remaining account quotas, configure staging allowlist and restricted origin; never publish fixtures or secrets. Test genuine Google sign-in, revoked/removed users, two-device same-household edits, denied outsiders, concurrency/retries, realistic CPU/storage/quotas, offline/reload behavior, physical iPhone install and camera. No real inventory or AI calls. Stop if security or cost conditions fail.
3. **Receipt and assistant inputs:** verify receipt arithmetic and uncertain fields, real device manual entry and barcode; solve an affordable, privacy-appropriate receipt capture path with human review. Test structured draft imports and scoped/authorized assistant read/write interfaces. Don't claim a live Muse connection until demonstrated. Keep essential in-app functionality independent of external AI.
4. **Migration rehearsal:** obtain separate approval to access live data read-only. Export immutable backups and test restoration. Build explicit offline Firestore-to-D1 mapping preserving household membership, all item IDs, inventory quantities, batches, locations, expiry, purchase/price/activity history, deduplication records and original values. Flag ambiguous units/categories or package/portion yields; require human resolution, not guesses. Reconcile totals and provenance, dry-run repeated import idempotently and rehearse rollback. Do not drop old records or overwrite production.
5. **Cutover approval:** show the owner a tested pilot, precise verified limitations and migration reconciliation. Obtain explicit approval before changing main, deploying live or writing production data. Plan freeze/reopen writes, backup, rollback and reconcile edits after cutover; never run both versions as independent writable sources of truth. Verify health, shared sync and key purchase-to-consume flows after release. Avoid any new expense; if free limits fail, stop and propose a viable alternative.

The next developer should work through reversible blockers independently, provide an implementation plan first for major design changes, and request input only for actual product decisions, credentials, infrastructure or migration approvals. Keep the app working for humans whether an assistant is available or not.

## Gate 1 recovery

Recovered 027fd73ea2aca92c238969b06c666b984a4d925c directly on its verified parent 29c8833868071c1400d6051126612fdabc489691 using cherry-pick without committing. The recovery branch remains unchanged. See [Gate 1 evidence and Gate 2 checklist](GATES.md). Gate 2 has not begun.
