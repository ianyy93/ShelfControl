import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
const app = initializeApp({ projectId: "demo-shelfcontrol" }, "local-api");
export const db = getFirestore(app),
  auth = getAuth(app);

import * as core from "./core";
export { Conflict, Forbidden, chunks } from "./core";
export const convertSnapshot = core.convertSnapshot.bind(null, db);
export const handle = core.handle.bind(null, db);
