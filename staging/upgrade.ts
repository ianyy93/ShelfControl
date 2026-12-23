import { convertSnapshot } from "./store";
import assert from "node:assert/strict";
async function run() {
  const mode = process.argv[2] || "dry";
  assert(
    mode === "dry" ||
      mode === "apply" ||
      mode === "rollback" ||
      mode === "resume",
  );
  for (const h of ["shared", "private"])
    console.log(h, mode, await convertSnapshot(h, mode));
}
run()
  .then(() => process.exit())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
