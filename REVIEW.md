# ShelfControl review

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
