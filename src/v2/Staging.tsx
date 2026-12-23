import { useState, useMemo, useEffect } from "react";
import { initializeApp } from "firebase/app";
import {
  initializeAuth,
  connectAuthEmulator,
  inMemoryPersistence,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
} from "firebase/auth";
import {
  initializeFirestore,
  connectFirestoreEmulator,
  collection,
  query,
  where,
  onSnapshot,
} from "firebase/firestore";
import { household } from "./repository";
import Review from "./Review";
import { scan } from "./integration";
if (!["localhost", "127.0.0.1"].includes(location.hostname))
  throw Error("Local staging only");
const app = initializeApp(
  { projectId: "demo-shelfcontrol", apiKey: "demo-only" },
  "isolated",
);
const auth = initializeAuth(app, { persistence: inMemoryPersistence });
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = initializeFirestore(app, {});
connectFirestoreEmulator(db, "127.0.0.1", 8080);
export default function Staging() {
  const [uid, user] = useState(""),
    [lists, set] = useState<{ id: string; name: string }[]>([]),
    [selected, pick] = useState(""),
    [error, warn] = useState("");
  useEffect(
    () =>
      onAuthStateChanged(auth, (u) => {
        set([]);
        pick("");
        user(u?.uid || "");
      }),
    [],
  );
  useEffect(() => {
    if (uid)
      return onSnapshot(
        query(collection(db, "lists"), where("members", "array-contains", uid)),
        (snap) =>
          set(snap.docs.map((d) => ({ id: d.id, name: d.get("name") }))),
        (e) => warn(e.message),
      );
  }, [uid]);
  const list = lists.find((l) => l.id === selected);
  const repo = useMemo(
    () =>
      list
        ? household(db, list.id, uid, list.name + " · Local staging")
        : undefined,
    [uid, list],
  );
  return (
    <>
      <section>
        Local emulators · Mock receipt scan · Synthetic data only
        {uid ? (
          <>
            <button onClick={() => signOut(auth)}>Sign out</button>
            <select
              aria-label="Household"
              value={selected}
              onChange={(e) => pick(e.target.value)}
            >
              <option value="">Select household</option>
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </>
        ) : (
          ["alice", "bob", "carol"].map((name) => (
            <button
              key={name}
              onClick={() =>
                signInWithEmailAndPassword(
                  auth,
                  name + "@example.invalid",
                  "demo-only",
                ).catch((e) => warn(e.message))
              }
            >
              Enter as {name}
            </button>
          ))
        )}
        {error}
      </section>
      {repo && <Review key={uid + selected} repo={repo} scanner={scan} />}
    </>
  );
}
