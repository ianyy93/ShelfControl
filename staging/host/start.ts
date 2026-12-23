import { initializeApp, applicationDefault } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { settings } from "./config";
import { gateway } from "./server";
let cfg: ReturnType<typeof settings>;
import { existsSync } from "node:fs";
import { homedir } from "node:os";
if (
  process.platform !== "linux" ||
  !process.env.HOME ||
  existsSync(homedir() + "/.config/gcloud/application_default_credentials.json")
)
  throw Error("Require clean Linux workload identity");
try {
  cfg = settings(process.env);
} catch {
  throw Error("Invalid isolated staging configuration");
}
const admin = initializeApp({
  projectId: cfg.project,
  credential: applicationDefault(),
});
const server = gateway(
  cfg,
  getAuth(admin),
  getFirestore(admin),
  "dist/hosted",
).listen(8790, "127.0.0.1");
server.requestTimeout = 30000;
server.headersTimeout = 10000;
