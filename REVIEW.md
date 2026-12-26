# ShelfControl review

For the isolated Firebase integration, see [STAGING.md](STAGING.md). Install the staging dependencies with `npm ci --prefix staging` before typechecking. The following review instructions describe the default offline build.
The root route on this branch is a synthetic-only review app. Keep it off production. Use npm ci, npm run build and npx vite preview. Run npm test and npx tsc --noEmit. With Chromium installed, run CHROMIUM_PATH=/usr/bin/chromium node checks/mobile.mjs against localhost port 4173. Run node offline.mjs after building to package the static client as ShelfControl.html. Download and open in a modern browser with IndexedDB enabled. History includes Reset sample. Storage is local to the browser and origin. Use only synthetic receipts.

Record purchase accepts manual lines, a sample scan, or JSON. Example assistant input

```json
{"id":"demo-42","store":"Sample","date":"2026-01-10","lines":[{"name":"Pork chops","purchaseUnit":"tray","purchased":1,"inventoryQuantity":null,"totalPrice":12}]}
```

Resolve the unknown tray in Inventory with 9 pcs. Enter 4, a label and freezer location, then split. The remaining 5 keep their original label until edited. Batch meals are estimates for all remaining contents. Weekly reserves reduce coverage proportionally. Expiry review includes stock expiring before or on the next shop. Today's coverage excludes already expired stock. Soup assignments persist until removed or consumed. Identical store, day and lines are conservatively blocked even with distinct references.

## Before any rollout

The legacy App and its Google sign-in and household subscriptions remain in source. No live host or upgrade switch is enabled. The optional PurchaseForm scanPhoto callback can receive integration.scan for the existing Worker. The original parsed response is retained, not image bytes. Assistant imports are reviewed locally. No plugin network API is available.

The Firestore transaction adapter expects an already provisioned, authorized version 2 household document. It is intentionally never called by the sample. Current rules and legacy item documents do not provision that document. Before release design bounded receipt and history storage (the prototype snapshot faces the Firestore document limit), wire authenticated subscriptions, verify membership and concurrent edits in emulators and staging, and validate Worker output and price semantics with consent. Test real device installation after clearing stale icons. Keep plugin authorization and idempotent server requests for a separate review.

dryRun accepts legacy grocery item rows only. It retains original fields on legacy, including price and activity arrays. Resolve flagged categories, package amounts, mixed units, outstanding unprocessed quantities and restock targets before any write. No migration writer is included. Review backups and a rollback plan first.

### Inventory units

A batch stores one remaining quantity in its item's unit. Pork chops use pieces across labelled bags, soup bones use one portion per prep bag, and instant noodles use individual packs. Select an existing item and enter the stock quantity once. By default a manual receipt records the same quantity and unit. Select **Different receipt packaging or unknown stock** for a receipt priced in another unit, such as kilograms of bones. Leave stock blank until the prep bags can be counted. History keeps the receipt quantity and price after consumption.

Opening an earlier synthetic sample retains the original bone weight as legacy data and flags it for review. Resolve each unknown batch by entering the actual portion count. Reset sample in History to start from the fresh demonstration.

### Mixed multipacks

Select Instant noodles under Record purchase. Tap 3-pack, enter the line price if known, then tap **+ Another bag size** and choose 5-pack. The two bags add eight individual packs in separate batches. Change Bags purchased for multiples of the same size. Choose Other size for a custom size, a counted total or an unknown quantity. The last five distinct custom sizes from this item's receipts are offered alongside 3, 4 and 5. None is preselected. Use **Use 1 pack** in Inventory to consume one individual pack.

Run CHROMIUM_PATH=/usr/bin/chromium node checks/multipacks.mjs with the preview server running. Pass the standalone HTML URL as an optional argument to test that build.

### Retail products and preparation

In Record purchase, choose **Try carrots, loin & Wagyu** and review each line. The carrots are CAD 2.99 per kg, sold as 0.6 kg for CAD 1.79. The confirmed two pieces are ready for soup. The displayed CAD 0.90 per piece is an average rounded for display. Printed price, basis quantity and unit, currency, positive discount and net total remain separate. Arithmetic checks allow one cent for rounding when price and sold units convert. Incompatible pricing bases need human review. Compare prices only within a currency. No exchange rates are applied.

Choose **Save & process now** or confirm and return to Inventory later. Pending purchases appear above ready stock. For the loin enter 4, 5 and 5 as three outputs to Pork chops. For Wagyu keep the same item and enter 250, 300 and 250. Use different labels and locations as needed. The sample already contains nine chops. Partial inputs leave the remainder in place. Waste uses input units. Equal cost per output unit includes waste. It is a derived allocation, not a market price. Parent and receipt line IDs are retained in processing records under History. Same-item repacks and compatible mass or volume transformations must balance. Other yields require manual confirmation. Pending weekly categories pause shortcut suggestions until reviewed. Unit changes are blocked for stocked items, targets, list quantities or linked variants.

Barcode & product appears on each receipt line and below Inventory. Try the check-digit fixture 036000291452 on instant noodles, select a bag size, name the variant and enter a store receipt alias before confirming. A subsequent lookup of 0036000291452 identifies that same product. Size suggestions need confirmation. Inventory offers exact-variant listing and a confirmed one-unit deduction from a selected matching batch. No external lookup. The optional camera uses a single photo with native BarcodeDetector where available. Manual UPC-A or EAN-8/13 is the fallback. No UPC-E, GS1 2D parsing or local price/weight decoding. Device compatibility remains unverified.

Structured imports accept optional line fields code, variant, alias, currency, unitPrice, basis, basisUnit, discount, uncertain and pending (target item ID). Original import data stays on the receipt. The Worker schema and adapter are staged only. A pricing basis is never substituted for missing as-sold quantity. A real backend still needs authenticated household integration and bounded storage. All catalogue entries and processing events here are browser-local.

After build, run node offline.mjs and copy ShelfControl.html to dist for local testing. With vite preview running, CHROMIUM_PATH=/usr/bin/chromium node checks/prep.mjs exercises the standalone HTML over localhost. No production endpoint is needed.

### Default consumption

Create an item in Shopping or Record purchase. Check the inventory unit and suggested action. Each item can use a fixed amount, the entire selected prepared pack, or manual entry. Defaults use the category and canonical unit. A portion or individual pack defaults to one, meat counted in pieces or grams suggests a prepared pack and dry goods by weight suggest manual entry. Set a fixed weight for a regular serving. Changing units clears the old amount.

In Inventory expand the item and select the labelled batch using its location and expiry. The shortcut displays the amount it will deduct. Enter an amount and tap Consume for a partial override. Change the saved action under Default consume. Processing and splitting create separate prepared batches. Mark a direct purchase as one prepared pack only if the entire batch is a single pack. This setting never changes the stock unit. The app never chooses a batch automatically.

Ready batches appear before reserved batches, then expired, pending or unknown stock. Within each group the earliest expiry comes first and freezer stock follows non-frozen stock on ties. Expired batches have no shortcut. Pending and unknown quantities must be prepared or resolved. Stale shortcuts are rejected when the batch changes. Unmarked older batches remain unconfirmed unless processing provenance or the original sample fixture establishes their identity. Legacy migration defaults to manual.

Run CHROMIUM_PATH=/usr/bin/chromium node checks/consume.mjs against the standalone HTML served locally as above. It creates a new grain, repacks it, reloads, uses a selected pack, then checks partial, fixed and manual amounts. The preparation suite also checks both sizes of Wagyu pack.

### Embedded sample and units
History → Reset sample opens a keyboard-accessible in-app dialog. Cancel keeps edits. Restore replaces only the synthetic IndexedDB record in a transaction and opens Inventory on success. Serve the standalone HTML locally and run CHROMIUM_PATH=/usr/bin/chromium node checks/reset.mjs http://127.0.0.1:4193/ShelfControl.html to exercise an iframe without modal permission. The embedded origin must allow IndexedDB.

Entries use native disclosures and keep purchase form controls mounted. Unit menus separate mass (oz is mass), volume, count and packaging. Existing mass/volume stock allows a compatible entry unit. The receipt keeps its original units. No fluid ounce assumption or implicit packaging/count conversion. Unrecognized legacy units need review before new purchases.

### Optional preparation shortcuts

Record purchase goes directly to stock unless a preparation action is selected. For ordinary items expand **Optional prep** only when needed. Meat has a one-tap repack or portion action. Whole pork loin can suggest existing Pork chops when the categories and piece unit match. A completed transformation for the exact source takes precedence. Selecting a pending destination alone does not teach the shortcut. A later same-item repack supersedes the previous transformation.

**Other output…** searches by name and can explicitly create an empty item with category and unit. Creation saves that catalogue item immediately, independently of the purchase. Only confirmed processing creates output stock. Changing the output clears entered yields. Labels, locations and expiry edits stay in place. No weight or count is inferred.

Run checks/outputs.mjs against the same standalone URL as checks/consume.mjs to verify the mobile picker, new output, yield reset and recall after reload.

### Mobile alignment and scrolling

Run `node checks/layout.mjs http://127.0.0.1:4193/ShelfControl.html` against the local standalone build. Use CHROMIUM_PATH for system Chromium or ENGINE=webkit with Playwright WebKit installed. The check covers 320, 375, 390, 430 and 768 CSS pixels, aligned controls, horizontal overflow, scrolling between expanded items, collapsing, and stacked History headings.

Shopping uses a dedicated row for the date and item selector below 375px. Wider phones keep the date and counts together with the plan action below. Item headers taller than 88px scroll away. At viewport heights of 510px or less only the page heading sticks. Physical iOS keyboard, date picker and installed safe areas require device testing.

## Device-local private inventory test

The offline HTML has a file picker and paste box under **History → Test a private inventory copy**. Hosted and Firebase emulator entry points do not offer it. Use only an owner-controlled browser profile and trusted, stable origin. The offline HTML has no network API. Input stays local. Review is in memory until confirmation. Choose **Discard file** to clear the review.

**Download original import file** saves the validated source text locally as ShelfControl-inventory.json before import. It contains all original rows and fields, including unselected items. It is not redacted, encrypted or a backup of subsequent edits. Check the source before pasting. Keep it private. Do not attach it to the Site or share it through a public URL.

Confirmed stock has fresh random IDs and its own IndexedDB database (shelf-private-stock, schema 1). It never enters the sample database or sync channel. Edits survive reload and ordinary app updates on the same storage origin and partition. A conflicting tab must reload. Unsupported schemas fail closed. Switching devices, file paths, origins or site storage partitions, clearing data, storage eviction or private browsing can lose access. Anyone with access to the same browser profile and origin could see the records. Use **History → End private test → Return to sample** to delete the local copy and test edits only. No live data or source file is changed. Keep the original separately for re-import.

### Obtain one household's stock

The v1 UI in this repository has no stock export. For a few items, copy the displayed fields from an already open, authorized household view into a local UTF-8 JSON file. For raw batch and history fields, an existing authorized project reader can view **Firebase console → Firestore Database → Data → lists → the selected household document → items**. Check the household name before opening the items subcollection. Read just the selected item documents and transcribe their stock fields into the format below. Stay within existing free read quota. Do not use edit, managed export, billing setup, a new account or service key. Do not sign in through a link or script supplied by a preview. For bulk extraction, use a separately reviewed read-only export process with existing access. No production connection is needed by the preview.

Create a plain object with format and items as shown here. This synthetic example represents two bags, each containing 500 g.

```json
{
  "format": "shelfcontrol-legacy-inventory",
  "version": 1,
  "items": [{
    "name": "Example peas",
    "category": "vegetables",
    "inventoryQuantity": 2,
    "inventoryEntries": [{
      "quantity": 2, "amount": 500, "unit": "g", "location": "Freezer",
      "label": "Example bag", "dateBought": "2026-01-02", "expiryDate": "2027-01-02"
    }],
    "priceHistory": [{"date":"2026-01-02","store":"Example shop","quantity":2,"unitStr":"bag","price":5}],
    "activityHistory": [{"date":"2026-01-02","type":"added","quantity":2,"unit":"bag"}]
  }]
}
```

Paste this object into **Paste inventory JSON → Review pasted JSON** or choose the file. The earlier shelfcontrol-stock-v1 envelope is also accepted. ISO createdAt and updatedAt strings are retained. Use numbers for quantities and prices, calendar dates in YYYY-MM-DD form and v1 field names from src/types.ts. Keep the original count and omit unknown amounts. Do not divide by a guessed package size. Include only inventory data you may copy. Remove identifiers, notes, credentials and personal text even inside names, labels, locations, tags or store fields. Never upload this JSON to Library, the Site builder, Git, chat or a converter. Use a trusted private browser and the standalone offline file if the embedded view restricts file selection.

### Reconcile before confirming

- Limit one household per file, 5 MB and 1,000 items. An offline file cannot prove ownership or detect mixed origins without source metadata. Inconsistent list IDs and duplicate source IDs are rejected when present. IDs are discarded.
- Select the intended items explicitly. Review original stock fields, batches, locations, dates, price and activity counts and warnings. Compare the selected totals against the household view. Choose **Review selection → Start private test** only when satisfied. Check for **PRIVATE COPY · Local**.
- The existing legacy mapper is used with conservative checks for inconsistent totals, invalid expiry, unknown contents and units. Ambiguous categories need review. Unprocessed counts remain historical only. Prices and activities are preserved as original stock records under History. No simulated purchase is invented. Account data, free-form notes, shopping quantities, household plans and replenishment preferences are excluded.
- Run checks/private.mjs directly and with EMBED=1 (iframe allowing scripts, same-origin storage, forms and downloads) against the served offline HTML with Playwright Chromium and WebKit using synthetic data only. Never run browser tests or collect screenshots, traces or diagnostics with a private file.

## Retail variants and existing private copies

Inventory shows the item's available total in its existing stock unit. Expand **Canned tomatoes** in a fresh sample to see 10 cans across 425 g and 180 g groups. Open a size to choose a brand and batch. The first suitable batch follows the existing expiry and storage order. No deduction happens on expansion. A single size opens directly to its batches. An item without variants uses the ordinary batch controls, with a shortcut on the closed row for one eligible unreserved batch and a configured default.

**Record purchase → Brand & size** is optional. Choose a saved variant or enter a brand and/or the printed contents. For count-based stock, the size refers to one stock unit, such as 425 g per can. Buying two outer cartons still requires confirmed inventory counts. Variable freezer bags remain prepared batches. The purchase and batch keep the variant, while receipt packaging, multipack count, stock unit and price basis remain separate. A purchase with known net cost and confirmed mass or volume shows an effective price per 100 g or 100 ml. The recorded price stays unchanged. A split or same-item repack retains the source variant. Processing into a different item keeps the original line link without assigning the source variant. Shopping coverage and minimums continue to use the parent item.

Existing local storage keeps the same origin, database name, key and schema contract. No new copy or re-import is needed. A new origin or browser storage partition cannot see that database. Keep the same private Site and profile. The app reads explicit, retained legacy contents and opened flags without rewriting records. A legacy weight balance remains weight, even when its original package size is known. Unconfirmed balances stay unknown. Do not merge similarly named records, infer brands from labels, restore fields absent from the saved copy or apply proposed data corrections through this update.

Run the offline browser test with **PREVIOUS_HTML** pointing to the synthetic revision 10 HTML and **node checks/variants.mjs** against the rebuilt preview served at 127.0.0.1:4193/ShelfControl.html. It edits synthetic stock in the earlier page, reloads the same URL with the newer file, and compares the full saved record. Do not use real inventory in automated tests.

### Shopping and inventory views (offline revision 12)

* Start in Shopping. Tick a cart checkbox for this session only. Expand a row for **Check price** or **Record item**. Only confirming a purchase changes inventory and reduces the matching list quantity. Expand **Meal plan** for the weekly settings.
* Inventory remembers the grouping and sort order in this browser. Each row counts the visible batches only. Ready stock includes recorded expired stock, flagged separately. Shopping's on-hand check excludes expired and pending quantities. Unassigned locations have their own group. Dates sort within each group by the first matching date in the selected direction, with missing dates last. Next 7 days includes today through day six in Toronto. Expired means before today.
* Check price is also available on an expanded inventory item or matched purchase line. Select a product and currency, then enter the total and quantity. New net line totals need a known quantity. Explicit printed price bases can stand alone. Weight and volume rates are per 100 g or 100 mL. Counts use the item's own unit. Distinct product identifiers, sizes, brands, currencies and bases stay separate. Older records form separate series. Only explicit deal quantities and prices or a quantity of one with a known unit can resolve v1's unit-price versus total ambiguity. Review the originals in History. Unknown currency or unspecified package size requires confirmation before showing comparative statistics.
* The bars show up to 12 observations, oldest first. Last, median and lowest use the full selected series. Guidance requires observations on two dates within 90 days and uses a 10% difference from the median. It does not assess stock need or predict future sales. A quote is discarded on close.
* Use the same browser storage and origin for the upgrade. No storage migration, reset or re-import is required. To exercise the upgrade locally serve the new HTML on port 4193 and run `PREVIOUS_HTML=/path/to/synthetic-v11.html node checks/storeView.mjs` with Chromium and WebKit installed. This intercepts one page load with the old synthetic app, edits a synthetic private copy and verifies the saved snapshot after reload.

### Private review revision 13

Inventory hides known empty items by default. Use **Show out of stock**, search by name, or **Filters → Out of stock**. The complete catalogue remains available in Shopping and Record purchase. Unknown quantities, pending prep and unresolved imported totals remain visible.

**History → Review stock/units** is available inside a browser-local private copy. Use it after a new import or directly on an existing copy on the same origin. No reset or re-import is necessary. The device alone reads the proposal, which can contain sensitive original data. Never add a household file to source control, static assets or logs.

#### Correction file

Use **Load correction JSON** to select a JSON file or paste text and choose **Preview corrections**. Use UTF-8, up to 12,000,000 bytes for a file. Here is an entirely synthetic example.

```json
{
  "format": "shelfcontrol-stock-review",
  "version": 1,
  "changes": [
    {
      "source": {
        "name": "Fixture tins",
        "category": "pantry",
        "inventoryQuantity": 10,
        "inventoryEntries": [
          {"quantity": 5, "amount": 425, "unit": "g", "location": "Pantry", "brand": "Fixture"},
          {"quantity": 5, "amount": 180, "unit": "g", "location": "Shelf"}
        ]
      },
      "category": "Canned & Preserved Foods",
      "unit": "can",
      "batches": ["packages", "packages"]
    }
  ]
}
```

* Supply 1–1,000 changes. Each change has exactly the four fields shown. Use the complete original item object for `source`, including unchanged entries, price and activity histories and timestamps if present. Exclude account metadata. Preserve array order and data types. The same allowlist as the original stock importer strips external IDs and unknown fields. Comparison uses the entire canonical saved source, with object keys sorted. Where the saved row has no brand/package fields or no price currency, these later optional fields are omitted from that comparison for older copies. Incoming data cannot restore absent metadata or supply new stock. Distinctions lost in the original import cannot be reconstructed. Exclude records that are indistinguishable after projection. Duplicate targets, nonunique sources, missing rows, edited rows, previously reviewed items, outstanding unprocessed quantities and rows without batches are skipped. Never use an item name alone.
* The category must match a label from `src/v2/domain.ts` exactly. Canonical unit keys are `pcs portion head bunch slice dozen pack bag tray carton bottle can box jar roll package tub case pouch g kg lb oz ml l`. Unsupported targets, unknown methods and malformed changes reject the draft. The file never accepts replacement quantities, prices, item IDs, batch IDs, arbitrary patch operations or new records.
* Supply one method per original entry in order. For a positive item total without entries the mapper creates one unknown batch, so use `["check"]`. Omit zero items without batches.
  * `packages` proposes recorded package count only for a packaging target. Use only when one package really corresponds to one target unit. Check any proposed printed size separately. Clear the size checkbox for variable contents.
  * `contents` proposes count × explicit amount in a compatible unit. Two bags with amount 3 and unit pack produce 6 individual packs. Only compatible mass or volume units can convert across units.
  * `individual` is an explicit proposal for target pack where the original unit is serving or servings and the amount is a positive integer. Use only with evidence that each serving is an individual pack. The reviewer must verify this correspondence.
  * `check` leaves the quantity blank. Use this whenever the source is incomplete, price-like, variable or ambiguous. Never infer portions from mass or put proposed physical quantities in the file. Opened entries, variable labels, fractional package counts, inconsistent totals and invalid expiry do not get automatic quantities. Leave them unchecked until verified.
* Expand each proposal. Inspect the original evidence, target category, unit, quantity, location, expiry and optional size. Adjust the amount after counting. Uncheck a batch to leave it untouched within the same unit. Unit changes require all batches. Select each verified item explicitly. Review the selected items, then **Review changes → Apply checked changes**. Cancel writes nothing. Selected amounts must be finite, nonnegative, at most 100 million, and whole for cans and packs.
* The local IndexedDB transaction checks generation and revision, re-creates the import baseline, validates every selected item, and commits all or none. It keeps stock IDs, originals, prices and activity, and appends a before/after history entry per item. Each reviewed item is locked against repeat proposals, including partially reviewed items. Skipped batches retain their values. Use ordinary inventory controls for later edits. The raw proposal and uncommitted selections are temporary. Review again after leaving History.

#### Receipt review

Use Record purchase to type a name, pick a catalogue item, or import assistant JSON. The top three local candidates consider name similarity, variant, barcode, brand, printed size and same-store aliases. A conflict is a prompt to review. Choosing a suggestion may replace the draft variant. A manual existing-item choice counts as confirmation. Check each new product, barcode selection and external receipt line before **Confirm purchase**. Recheck external lines after edits. Conflicting IDs or units require uncertainty review. Incompatible quantities are cleared. Confirming the saved purchase records its alias for later suggestions. There is no autonomous receipt writer or Muse connection.

Run `PREVIOUS_HTML=/path/to/synthetic-v12.html node checks/reviewStock.mjs` against the built offline preview on port 4193. Omit the environment variable to exercise a fresh import. The synthetic workflow uses paste in Chromium and a local proposal file in WebKit.

### Revision 14 • targets, shortcuts and resumable private review

**Shopping → Suggestions → Category targets** lets the household opt into one goal per category. Until configured, previous settings continue. Use the shared meal option for vegetables, meat, Frozen Entrées & Prepared Meals, Frozen Breakfast and Breakfast. A serving estimate refers to one household meal. Batch estimates take precedence over per-item estimates, which take precedence over an optional category rate in a compatible unit. Unknown quantities never count. The stock option adds only compatible units. Distinct count units require an explicit earlier conversion. Select only interchangeable foods in Included items & exceptions. Compatible future items will participate automatically. Uncheck an item to retain its own minimum. Incompatible items retain separate minimums. Zero or Off stops category prompts and reactivates personal minimums. Original weekly meals and soups remain saved.

Shared coverage looks ahead to the next shop. It excludes expired batches, goods expiring before that date, pending preparation and soup-tagged stock. A gap is informational. Inspect the goal before choosing anything to add. Categories remain separate, even in the same freezer. For an older item choose **Inventory → item → Category**. Earlier saved categories are unchanged unless explicitly reviewed. Frozen alone remains ambiguous. The test inventory uses explicit category names.

**Inventory → •••** opens actions for that row. Only shown eligible batches are candidates for default use. Confirm the batch and actual amount. Open the full item to adjust a quantity or handle reserved stock. Add a chosen list amount or start a purchase. Cart ticks never deduct inventory. Repeat quantity copies the confirmed quantities and variant for review, without the previous price or expiry. The last two matching default-use observations out of three in the same canonical unit can suggest a default. Whole prepared packs are recognized across differing sizes. Save explicitly to change the preference. Historical uses with no recorded unit cannot teach a new default.

The prep shortcut can be set to no prep, repack or transform. Learn from processing uses the latest completed output for that item. Nothing infers a yield. The demo's loin shortcut is explicit fixture data and can be overridden. Shared target and prep commands are validated on the local trusted service.

**History → Review stock/units** accepts the same revision 13 proposal format. New partial reviews record approved batch IDs and the exact post-review item baseline in the private browser database. The progress filter separates partials, required checks, suggested amounts, completed items and locks. A reviewed batch is never eligible twice. On resume only the remaining batches are editable, in the same item unit and category. Unit changes still require all batches verified together. Subsequent changes lock the item. Revision 13's old item-only stamp cannot establish which individual batches were approved, so such items remain locked. This supersedes the blanket item lock described above for new reviews. Reload the same proposal if its temporary suggestions are needed again. No reset, import replacement or new browser origin is needed for an upgrade.

Run **node checks/refinements.mjs** against the synthetic HTML on loopback port 4193. Set **PREVIOUS_HTML** to a saved v13 synthetic HTML for the upgrade path. Browser fixtures in **muse/** are fictional. Use a fresh isolated profile for an independent test and never share a household copy. Offline files support manual and structured drafts. Authenticated assistant access, real scanner calls, recipe library access and alert delivery are future work.

### Revision 15 • Flash regression pass

Inventory → Review stock opens the scoped checklist. The expired-batch policy is a hard stop on use and processing. Discard removes the whole selected batch with explicit confirmation and history. A date alone cannot establish safety. Revision 16 supersedes the earlier 500-count limit. No generic undo.

A printed receiptRef is scoped to a store across dates. Structured drafts retain their original reference. Repeated IDs or matching fingerprints block. Same-store baskets with identical normalized line names, as-sold quantities, units and package counts within seven days require review even when prices differ. Distinct printed references can disambiguate identical baskets. Other changes such as different line names may escape this heuristic. Receipt fields subtotal, discount (additional receipt-level), tax and total use the same currency. Compare summed net line totals against subtotal and subtotal minus discount plus tax against total. Incomplete or conflicting totals need explicit review. Do not allocate unknown taxes. Review approval covers the exact draft, household revision and candidate IDs. Imported approvals are discarded. A browser interaction is not a credential. Future assistant requests must be restricted to draft-only authorization, with separate owner confirmation before mutation.

Use checks/flash.mjs with the served offline HTML. Use PREVIOUS_HTML pointing to revision 14 with checks/refinements.mjs. Test only synthetic data. Recipe holds, substitutions, alert deduplication and revocable household-scoped assistant permissions remain future work. No assistant or scanner service is connected in the offline build.

### Revision 16 • Verify actual yields

When units have no defined conversion, enter actual quantities for each output batch. The form shows the input, waste, total and split, plus net input per output unit. Check **I verified this yield and batch split** before confirming. Every run requires fresh approval. No prior yields are filled in. A warning appears when net input per unit is less than half or more than double the last verified value for this same source, destination and units. That comparison cannot establish the physical yield. Older records without explicit verification do not supply a baseline.

The shared command validates the review against the revision, source batch, units, amount used, waste and ordered output details. Review data is a consistency check, not a credential or proof of human identity. Existing household authorization remains necessary. Keep assistant access draft-only. Cross-unit counted outputs must be positive whole numbers with the same technical quantity limit as the server (100 million per output). Same-unit and dimensionally compatible repacks conserve material including waste. No migration or reset.

Use checks/prep.mjs with Chromium and ENGINE=webkit. Run checks/refinements.mjs with UPGRADE_PARTIAL=1 and PREVIOUS_HTML set to the synthetic v14 or v15 HTML to exercise a partially reviewed private fixture across an upgrade. Only run staging/clients.ts against the local demo emulators.

### Revision 17 • Pieces, prepared portions and local review

New stock defaults to pcs. Choose portion when the contents cannot be counted reliably, or use mass or volume. Purchase units and the historical receipt stay separate. A bag of three and a bag of five contribute eight pcs only after the buyer supplies those sizes. Existing pack, can, bottle, head and other labels stay readable. Nothing converts these units globally. A prepared batch is one use-together portion with a known remaining quantity. Partial use reduces its contents. Ready portion counts exclude expired, pending and unknown quantities. Meal estimates remain separate.

In a private copy open History → Review stock/units → Load correction JSON. Choosing a file previews it immediately. Alternatively paste text and choose Preview corrections. The private IndexedDB snapshot retains only matched plans keyed by existing item ID alongside the existing inventory. Removing the private copy also removes these plans. Selection, approval and manual input are never restored. Save a checked subset before leaving. Reloading the same file is safe. Older files still work. Never import inventory again to update a proposal.

Review together lists unchanged, fully supported proposals with category, old quantity, contents, container evidence and location. Exclude any questionable row before confirming. Opened, ambiguous, partially reviewed, modified and locked rows cannot enter this group. Check individually opens one remaining proposal at a time. Use Next to skip. Confirm the actual amount and mark a batch as one prepared portion only when the batch really is used together. Skipping a batch still requires keeping its existing unit. The v1 correction format accepts an optional packageLabel with a pcs target. This is a display label only. The packages method proposes the original container count. The individual method still requires separate human verification of the serving relationship. No new price is inferred.

Run checks/simple.mjs against the synthetic standalone build for Chromium and WebKit mobile. Use UPGRADE_PARTIAL=1 with PREVIOUS_HTML pointing to synthetic revision 16 for checks/refinements.mjs. Never serve an inventory snapshot, correction file or generated private report in the static app.

## Recorded setup in the offline private copy

Stay on the same browser and site. In History → Review stock/units → Load correction JSON, choose the private setup file. Inspect Check later or All proposed items and choose Apply recommended setup once. Cancel leaves the copy untouched. If interrupted before applying, choose the file again. Inventory → Review stock lists physical counts needed. Resolve a batch in its displayed unit, including an explicit zero if none remains. Recorded quantities describe the source date and do not certify today's stock. Original evidence remains under Review stock/units. Keep proposal files private as they contain source records.

The local format is `{format:"shelfcontrol-setup",version:1,asOf:"YYYY-MM-DD",changes:[{source,category,unit,packageLabel?,rules}]}`. Source is the full allowlisted original used for stock review. Rules follow entry order and contain no replacement amounts. Use count for supported container counts, contents for confirmed explicit multiples, measured for direct compatible measurements, printedPack for an explicit single printed pack factor, and unknown when unresolved. Empty rows require a recorded zero. Opened batches with uncertain remainder stay unknown. Setup retains IDs, dates, raw records and history. It never creates a prepared portion from a generic batch. Category Other remains available for checking.

The transaction rechecks revision, original evidence and baseline. Duplicate matches, changes, earlier full or partial approvals, and prior setup are skipped. Older stock-review files remain supported for eligible rows. No remote migration or automatic application occurs. Run `node checks/setup.mjs` with the offline build served on port 4193 and optionally PREVIOUS_HTML pointing to a prior standalone build for a synthetic upgrade test.
