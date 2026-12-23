# Local release rehearsal

This is a loopback-only integration. **Do not deploy this build or its rules.** The emulator accepts simulated identities. The sample preview, V1, root security rules and deployed Worker are separate.

## Start from a clean checkout

Use Node 24, Java 21, Chromium and Firebase CLI 14.27.0. No cloud project, paid services, service-account file, real user credentials or Gemini key are required. This is the zero-service-cost option. Dependency downloads require connectivity.

```sh
npm ci --no-audit --no-fund
npm ci --prefix staging --no-audit --no-fund
cd staging
npx --yes firebase-tools@14.27.0 emulators:start --only auth,firestore --project demo-shelfcontrol
```

After Auth on 9099 and Firestore on 8080 are ready, use separate terminals from the repository root. Terminal two runs the server.

```sh
npm run stage:seed
npm run stage:api
```

Terminal three serves the staging browser build. The default build clears dist, so run it first.

```sh
npm run build
node offline.mjs
mv ShelfControl.html dist/
npm run stage:build
npm run stage:preview
```

Use http://localhost:4181/ with synthetic data only. The browser uses the Firebase client SDK, in-memory Auth and member-filtered list and revision subscriptions. The Vite proxy routes /api to the Node process at 127.0.0.1:8788. Never expose the preview or emulator ports. The default offline build can be served independently on port 4173.

```sh
export CHROMIUM_PATH=/usr/bin/chromium
npm run stage:check
npm test
npx tsc --noEmit
npx eslint src/v2 src/main.tsx staging/*.ts checks vite.config.ts
```

The checks create fixtures and change membership and inventory. Run serially on disposable emulators. Restart the emulators without importing data for a clean reset. The four offline review checks are listed in REVIEW.md.

## Identity and authorization

Alice owns shared, Bob is a member, Carol owns private. The buttons are synthetic logins. Google uses the same GoogleAuthProvider and signInWithPopup approach as V1 with the Auth emulator connected first. A new identity can create a household or open Household access and provide its UID to the owner. Only the owner can issue, supersede or cancel a 15-minute invitation for that UID. Share the list ID and token privately. Join consumes the token. Membership is capped at 20. Members may leave and owners may remove other members. Owners cannot leave. No automatic self-enrolment by list ID, global profile reads or outgoing messages.

Firestore rules allow members to read their own list metadata (including member UIDs) and sync/head only. Raw chunks, backups, operation keys, V1 items and invitations are server-only. Every inventory request verifies the token including revocation, then reads membership inside the transaction. Removing a user invalidates future reads and writes even with a previously issued token. Previously viewed information cannot be recalled. No persistent browser cache is configured for staging.

POST /api/household requires Authorization Bearer and X-Household. The draft action accepts a receipt and returns a normalized assistant draft without writing. It requires the same member authentication as manual entry. No external assistant identity, delegation or plugin publishing is enabled. Commit accepts a revision, operation key and typed command. The server validates strict schemas and computes stock, history, prices and provenance from stored data. Reusing the same key with a different actor or command conflicts. Retries within the UI keep the operation key. A new action after reload gets a new key, so reconcile uncertain outcomes before repeating consumption. Purchase fingerprints provide an additional duplicate check.

POST /api/receipt/scan requires membership and accepts image and mimeType as in the Worker. The fixture validates the envelope and returns uncertain weighted carrots without transmitting or storing the image. Scanner response failures are sanitized. This does not secure the existing production Worker. Keep the real model behind a trusted authenticated gateway with request quotas, signature and dimension checks, timeouts, redacted errors and no request-body logging before any activation.

## Storage, migration and recovery

The seed rehearses the V1 dry run and preserves the original rows and a native backup. Produce and Pantry are flagged. The two bags of greens have no confirmed weight. The original price and activity arrays remain available. No purchase history is synthesized. The second migration reads v2/current and atomically creates a version 3 revision marker and up to 32 private chunks of 64 KiB. It writes only changed chunks, deletes surplus chunks and appends one small command marker, all in one transaction. No new full operation snapshots are created. The old snapshots remain inaccessible to clients. The 2 MiB UTF-8 limit fails closed. This is a bounded small-household design. Reads still reassemble all chunks, command markers accumulate and stale invitation records need retention policy. Plan archival before the limit. Never silently purge history.

For the seeded households use npx tsx staging/upgrade.ts with dry, apply, rollback or resume. Dry computes sizes without writing. Apply is repeatable and does not reactivate paused storage. Rollback pauses version 3 while retaining the journal and original snapshot. Resume re-enables it. The verification script tests a two-document fixture, pause, rejected writes, unchanged original, repeated apply and resume. This is a data-level rollback rehearsal. It does not reroute real clients or replay V3 changes into V1. The legacy staging/seed.ts rollback option concerns only the old fixture head.

## Gates for a separately approved release

1. Obtain approval for isolated hosted infrastructure, identity configuration and cost limits. Local emulation cannot establish a free hosted tier. A managed Node runtime, Firestore reads and writes, backups, storage, egress and Gemini may incur charges. Do not enable billing, deploy, register OAuth domains or provision secrets here.
2. Use a separate project and least-privileged server identity. Remove all emulator endpoints, demo logins and test routes. Verify project, audience, issuer and named database configuration. Restrict origins, enforce per-user quotas, sanitize telemetry and use managed secrets. Exercise real Google sign-in, popup cancellation, revocation, expired invitations and account removal.
3. Test with consented fixtures on actual devices, including Apple touch icon, install and update, offline recovery, camera and model failures. Load-test chunk contention, limits, archival and idempotency across interrupted requests. Review V1 membership before import. Never combine V1 permissive join rules with the new rules.
4. Freeze writes and drain old clients. Export and test restore of V1 and any V2 snapshots, IDs and deduplication records. Dry-run each household, reconcile totals and prices, resolve ambiguous quantities and require explicit human decisions. Stop for any missing household, unexplained discrepancy, permission failure, unresolved conversion or capacity overrun.
5. Pilot one approved household behind reversible routing. Stop immediately for authorization leakage, lost or duplicate operations, inconsistent revisions or failed reconciliation. Pause writes, preserve the post-cutover journal, restore the verified reader and rules together and reconcile new edits before reopening writes. No production migration command is included.

## Verification limits

The local-only Playwright context blocked the Firebase popup helper at apis.google.com. The Auth emulator separately accepted a synthetic Google-provider credential, denied access to another household and allowed creation of an isolated household. This verifies provider-to-UID handling, not a real Google login. Use the three synthetic login buttons for offline rehearsal. The mock scanner tests the existing JSON envelope and review path, including rejected HTTP 400, 403, 429 and 500 responses. There is no Gemini call, real receipt extraction test or phone installation test here.

Old V2 operation IDs remain server-only. The V3 server rejects those IDs because the original snapshots lack a payload digest. Keep those markers for as long as old clients could retry. Operations committed before a connection failure should be checked in History before a new user action. Device-local copies, prior exports and screenshots cannot be revoked remotely.

For the **separate** isolated Node package and its hosting gates, see [HOSTING.md](HOSTING.md). The local emulator commands above must never be served on a public hostname.
