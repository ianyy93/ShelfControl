# Local integration runbook

This branch adds an emulator build to the same index.html and src/main.tsx entry point. Do not deploy it. The default build remains the private synthetic review. The previously deployed V1 and its src/App.tsx, src/lib/firebase.ts, named database configuration, root rules and Worker are untouched. Never point these tests at a real project.

## Reproduce locally

Use Node 24, Java 21, Firebase CLI 14.27.0 and Chromium. Install the isolated admin dependencies before typechecking. Use separate terminals for the emulators, preview server and tests.

```sh
npm ci --no-audit --no-fund
npm ci --prefix staging --no-audit --no-fund
cd staging
npx --yes firebase-tools@14.27.0 emulators:start --only auth,firestore --project demo-shelfcontrol
```

From the repository root, wait for both emulators, then run

```sh
npm run stage:seed
npm run stage:build
npm run stage:preview
```

Visit http://localhost:4180/ and enter as alice or bob. Pick shared. Carol belongs only to private. The sign-in buttons use synthetic Auth emulator identities with memory-only sessions. Everyone with access to this local demo can select any identity. Do not expose the preview or emulator ports. The visitor can scan an image against a local fixture, review the uncertain values, confirm the quantity, and see a second client's History update. The fixture ignores uploaded bytes and always returns weighted carrots. Only use test images. No Gemini or external catalogue requests are required.

```sh
CHROMIUM_PATH=/usr/bin/chromium npm run stage:check
npx tsc --noEmit
npx eslint src/v2 src/main.tsx staging/*.ts checks vite.config.ts
npm test
```

The checks mutate only emulator fixtures. For a clean reset restart both emulators without importing data. Run the default npm run build before stage:build since it replaces dist. The previous review instructions cover the four separate offline UI checks.

## Boundaries

V1 uses Google popup authentication, profiles, a membership query on lists, and item snapshots under lists/{id}/items. Its list-ID join flow permits self-enrolment. Staging instead provisions fixed memberships via the local admin seed. The staging rules deny client membership changes, backup access, self-join and unrestricted list reads. Never combine these rules with permissive V1 matches. V1 profile, invite, join, leave and owner administration UI are not enabled in this build.

The staging repository reads the current version and operation key together in a Firestore transaction. Every edit appends an immutable per-operation snapshot and advances the active revision exactly once. A retry with the same actor and operation key returns current state. Distinct submissions get new keys. Purchase fingerprints also reject repeated receipts. A stale emulator rules denial is retried only when a fresh authorized server read demonstrates revision advancement. Rules enforce membership, actor, timestamps, revision, structure and the paired write. Full stock semantics and history prefix validation run in the client. An authorized modified client could still submit invalid content. This is a bounded integration prototype with a 600,000-byte client cap and full snapshot per edit, unsuitable for sustained use.

## Migration rehearsal and rollback

The fixture-only admin tool fixes both endpoints to loopback and the project to demo-shelfcontrol. On seed it creates synthetic V1 lists and item documents once, performs a dry run, then atomically creates a native backup and a separate version 2 head. A repeat checks source equality and skips overwrite. The normalized item keeps its original row including price and activity arrays. Native timestamps are preserved in the archive. Produce and Pantry need human classification. The two bags of greens have no confirmed weight. Pantry package counts and unprocessed amounts remain legacy data for review. No receipts are fabricated from price history. Confirm units before resolving unknown batches. Source rows never change.

Use npx tsx staging/seed.ts dry on seeded fixtures. The rollback and resume arguments pause and restore both heads without deleting later events. verify-rollback checks the backup against V1, verifies the paused state survives another migration attempt, resumes and compares the complete head. A rollback switches readers back to unchanged V1. It does not replay V2 changes into V1.

## Before any release

1. Obtain separate approval for a real staging environment. Restore Google login and household management against isolated identities and a named test database. Review invitation and revocation policy and verify client cache isolation.
2. Replace snapshot storage with bounded per-entity documents and immutable receipts/events. Validate commands in a trusted service, enforce payload-bound idempotency across reconnects, and test adversarial member writes, quotas and failure recovery.
3. Validate the actual Worker contract, authentication, image limits, rate limits, rounding and uncertain scans with approved fixtures. Test real Google sign-in, camera fallback, PWA installation and icon updates on iOS and Android.
4. Before migration obtain a verified export, freeze writes, review per-household dry runs and resolve ambiguous units, reserves, unprocessed quantities and aliases. Preserve original IDs, timestamps and histories, reconcile totals, test restore and pilot one approved household. Keep V1 available and a reconciliation log for post-cutover edits. On failure freeze V2, restore V1 routing, retain the V2 journal and reconcile changes before reopening writes. No production writer or cutover is included.
