import { writeFileSync } from "node:fs";
// Emitted only into dist/free/assets so the default/main and offline builds stay unchanged.
const headers = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY
  Cross-Origin-Opener-Policy: same-origin-allow-popups

/
  Cache-Control: no-store

/index.html
  Cache-Control: no-store

/sw.js
  Cache-Control: no-store

/manifest.json
  Cache-Control: no-store
`;
writeFileSync("dist/free/assets/_headers", headers);
