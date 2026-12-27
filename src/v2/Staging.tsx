import { CreateHousehold } from "./CreateHousehold";
import { useState, useMemo, useEffect } from "react";
import { initializeApp } from "firebase/app";
import {
  GoogleAuthProvider,
  browserPopupRedirectResolver,
  signInWithPopup,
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
import { household, request } from "./repository";
import Review from "./Review";
import { scan } from "./integration";
if (!["localhost", "127.0.0.1"].includes(location.hostname))
  throw Error("Local staging only");
const app = initializeApp(
  {
    projectId: "demo-shelfcontrol",
    apiKey: "demo-only",
    authDomain: "localhost",
  },
  "isolated",
);
const auth = initializeAuth(app, {
  persistence: inMemoryPersistence,
  popupRedirectResolver: browserPopupRedirectResolver,
});
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = initializeFirestore(app, {});
connectFirestoreEmulator(db, "127.0.0.1", 8080);
export default function Staging() {
  const [ticket, show] = useState("");
  const [uid, user] = useState(""),
    [lists, set] = useState<{ id: string; name: string }[]>([]),
    [selected, pick] = useState(""),
    [error, warn] = useState("");
  useEffect(
    () =>
      onAuthStateChanged(auth, (u) => {
        warn("");
        show("");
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
              onChange={(e) => {
                show("");
                pick(e.target.value);
              }}
            >
              <option value="">Select household</option>
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} · {l.id.slice(-8)}
                </option>
              ))}
            </select>
          </>
        ) : (
          <>
            <button
              onClick={() =>
                signInWithPopup(auth, new GoogleAuthProvider()).catch(() =>
                  warn("Local sign-in failed"),
                )
              }
            >
              Google sign-in · emulator
            </button>
            {["alice", "bob", "carol"].map((name) => (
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
            ))}
          </>
        )}
        {uid && (
          <details>
            <summary>Household access</summary>
            <p>Your invitation ID · {uid}</p>
            <CreateHousehold
              key={uid}
              db={db}
              uid={uid}
              lists={lists}
              denied={() => {
                show("");
                pick("");
                set([]);
                warn("Access denied");
              }}
              created={(id, name) => {
                set((prev) => [
                  { id, name },
                  ...prev.filter((l) => l.id !== id),
                ]);
                pick(id);
                show(id);
                warn("");
              }}
            />
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget),
                  action = (
                    e.nativeEvent as SubmitEvent
                  ).submitter?.getAttribute("value"),
                  token = String(f.get("token")).trim(),
                  target = String(f.get("target")).trim();
                if (!action || action === "create") return;
                try {
                  const result = await request(
                    db,
                    action === "join" ? String(f.get("list")).trim() : selected,
                    { action, target, token },
                  );
                  show(result.token || result.house || "Updated");
                  warn("");
                } catch {
                  show("");
                  warn(
                    "Access change declined. Check the household, invitation and role.",
                  );
                }
              }}
            >
              <label>
                Household ID
                <input name="list" />
              </label>
              <label>
                Invitation token
                <input name="token" />
              </label>
              <button value="join">Join</button>
              {selected && (
                <>
                  <label>
                    Member ID
                    <input name="target" />
                  </label>
                  <button value="invite">Invite</button>
                  <button value="cancel">Cancel invitation</button>
                  <button value="remove">Remove member</button>
                  <button value="leave">Leave household</button>
                </>
              )}
            </form>
            <output>{ticket}</output>
          </details>
        )}
        {error}
      </section>
      {repo && (
        <Review
          key={uid + selected}
          repo={repo}
          onAuthError={() => {
            show("");
            set([]);
            pick("");
            warn("Access denied");
          }}
          scanner={async (file, s) =>
            scan(file, s, {
              Authorization: "Bearer " + (await auth.currentUser!.getIdToken()),
              "X-Household": selected,
            })
          }
        />
      )}
    </>
  );
}
