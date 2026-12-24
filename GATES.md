# ShelfControl staging gates

## Gate 1 local evidence

Node 24.22.3, Chromium mobile emulation, demo-shelfcontrol Auth and Firestore emulators, workerd/Miniflare with external fetch blocked. Use the locked root and staging installs. Follow STAGING.md for the local emulators, synthetic seed, local API and Vite preview. Run builds in this order because the default build clears dist.

```sh
export CHROMIUM_PATH=/usr/bin/chromium
npm run lint
npm test
npm run build
node offline.mjs
mv ShelfControl.html dist/
npm run stage:build
npm run free:build
npm run free:check
node checks/host.mjs dist/free/assets
# With the emulator API and stage:preview running
npm run stage:check
node checks/resilience.mjs
# Serve dist on loopback port 4193 in another terminal
for check in mobile prep consume reset multipacks outputs
do
  node checks/$check.mjs http://127.0.0.1:4193/ShelfControl.html || exit 1
done
```

* 110 tests across nine suites. Full lint includes typechecking. Generated staging/host.cjs is excluded alongside dist. Offline mobile checks cover reset in a sandboxed frame, multi-tab writes, barcode, pricing, processing, consumption, fractional stock and multipacks.
* Real emulator clients exercised membership and revocation, denied direct writes, isolated households, list increments, concurrent edits, idempotency, multi-document fixture conversion and rollback. Browser tests used mocked receipt scanning, manual entry, structured import, cross-client sync, manifest/icons and sign-out.
* The resilience browser test forced a remote revision during an unsaved purchase, interrupted synchronization and retried. A consumption actually committed before the response was replaced with 503. Exact replay left one of two pieces. A different edit was blocked. A 403 cleared household data and signing in again cleared the banner.
* The retry cache is memory-only. Do not reload or switch households to retry an uncertain operation. After losing the session, reconcile History first. A definite revision conflict can rebase an unchanged list increment. Changed batch contents require review. Historical digests can still match their original serialization.
* Staging uses UTC calendar dates consistently across browser and Worker. Existing explicit dates are retained. Check whether UTC day boundaries suit the household before release.
* The real Worker entry rejected invalid authentication, model configuration and invalid config methods. Local fixture identities exercised missing schema, malformed and empty requests, isolation, invitations, atomic writes, rollback and replay. The 6,500-activity fixture occupied 771,390 bytes in 12 chunks. Revision 9 to 10 forced a full rewrite. The harness counted four prepared statements on unchanged reads, 21 on the rewrite including 15 batch statements, and 11 and seven in one simultaneous replay run. Scheduling can vary. These count prepared SQL statements, not metered rows or CPU. The adapter stops above 48 prepared statements including retries. Keep the 16-mutation ceiling plus one epoch guard.
* Browser sign-in entry and static header rules were checked locally with intercepted requests. The simulated browser sent only its origin to a cross-origin endpoint. Signed test tokens and stubbed Google responses covered key restrictions and revocation. No external identity provider, hosted domain, physical device, billing or real inventory was involved.

## Gate 2 checklist for later approval only

- [ ] Obtain Ian's explicit approval for isolated free provisioning and testing. Verify separate unused Workers Free, D1 Free and Firebase Spark capacity, a private staging hostname and no-cost private ingress. No upgrade, trial credit, payment method, chargeable API or shared production quota risk. Stop if any condition cannot be met.
- [ ] Recheck the official limits linked in FREE.md. Workers Free currently allows 100,000 requests/day and 10 ms CPU per invocation. D1 Free allows 5 million rows read/day, 100,000 rows written/day, 500 MB per database, 5 GB total and 50 queries/invocation. Count index writes and retries. Measure actual CPU, rows and latency before adding testers. Stop at sustained errors, inadequate headroom or 12 chunks. Never auto-upgrade.
- [ ] Use a fresh Spark project sc-stage- followed by 6–20 lowercase alphanumerics. Verify billing is unlinked. Enable Google only, authorize the exact isolated staging domain and verify the project's own Firebase popup handler. No SMS, Firestore inventory, Admin credentials, Gemini or production settings.
- [ ] Set SC_WEB_KEY to a dedicated staging browser key restricted to required Firebase Auth APIs including Identity Toolkit and Token Service, and only the staging web and necessary Firebase handler origins. Browser documents send origin-only cross-origin referrers. Confirm sign-in, popup and token refresh. The key in config is public.
- [ ] Set a distinct SC_LOOKUP_KEY as a Worker secret for the same project, restricted to Identity Toolkit only. No browser referrer rule on this server request. Do not spoof Referer or loosen the web key. If mandatory IP restrictions cannot be met by free Worker egress, stop. Prevent logging query strings, tokens or payloads. The code's web-key fallback is unsuitable for referrer-restricted deployments. Verify lookup key absence from browser assets and config. Check accounts:lookup returns matching UID, verified email and validSince. Prove wrong project, expired, disabled, revoked, missing fields and blocked keys deny access. Provider unavailability must never authorize a read or write.
- [ ] Use isolated D1 only. Apply staging/free/schema.sql to an empty database and bind DB in a local copy of the example configuration. Set SC_PROJECT, SC_ORIGIN (exact HTTPS stage- host), SC_USERS (approved comma-separated Firebase UIDs). Bootstrap behind owner-only access with a nonmatching placeholder until the owner UID is verified. Do not set any model credentials. Keep workers.dev and preview URLs disabled, deny unapproved ingress, route API and config to the Worker, and verify static headers and no private caching.
- [ ] Only after separate authorization publish the tested free assets and Worker. No test bundle or migration endpoint. Run positive and negative auth, membership removal, replay, contention, quota exhaustion, Google popup behavior on iPhone, camera and PWA checks on synthetic data. On any exposure or reconciliation failure block ingress, preserve the isolated records and disable the route. No production migration or release is authorized.
