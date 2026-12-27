import { CreateHousehold } from "./CreateHousehold";
import { useState, useMemo, useEffect } from "react";
import { initializeApp } from "firebase/app";
import {
  GoogleAuthProvider,
  browserPopupRedirectResolver,
  signInWithPopup,
  initializeAuth,
  inMemoryPersistence,
  signOut,
  onAuthStateChanged,
} from "firebase/auth";
import { initializeFirestore } from "firebase/firestore";
import { isAuthError, household, request, statusHint } from "./repository";
import Review from "./Review";
import { scan } from "./integration";
async function config() {
  const cfg = await (await fetch("/config.json", { cache: "no-store" })).json();
  if (
    location.protocol !== "https:" ||
    !location.hostname.startsWith("stage-") ||
    !/^sc-stage-[a-z0-9]{6,20}$/.test(cfg.projectId) ||
    cfg.authDomain !== cfg.projectId + ".firebaseapp.com" ||
    !/^AIza[\w-]{35}$/.test(cfg.apiKey)
  )
    throw Error("Invalid isolated staging configuration");
  return cfg;
}
const cfg = await config();
const app = initializeApp(cfg, "isolated-hosted");
const auth = initializeAuth(app, {
  persistence: inMemoryPersistence,
  popupRedirectResolver: browserPopupRedirectResolver,
});
const db = initializeFirestore(app, {});
export default function Hosted() {
  const [refresh, update] = useState(0);
  const [ticket, show] = useState("");
  const [uid, user] = useState(""),
    [lists, set] = useState<{ id: string; name: string }[]>([]),
    [selected, pick] = useState(""),
    [error, warn] = useState("");
  useEffect(
    () =>
      onAuthStateChanged(auth, (u) => {
        show("");
        set([]);
        pick("");
        warn("");
        user(u?.uid || "");
      }),
    [],
  );
  useEffect(() => {
    if (!uid) return;
    let active = true;
    request(db, "", { action: "lists" })
      .then((rows) => {
        if (active) {
          set(rows);
          warn("");
        }
      })
      .catch((e) => {
        if (active) {
          if (!isAuthError(e)) {
            warn("Household refresh unavailable" + statusHint(e));
            return;
          }
          show("");
          set([]);
          pick("");
          warn("Access denied");
        }
      });
    return () => {
      active = false;
    };
  }, [uid, refresh]);
  const list = lists.find((l) => l.id === selected);
  const repo = useMemo(
    () =>
      list
        ? household(
            db,
            list.id,
            uid,
            list.name + " · Isolated staging",
            "",
            true,
          )
        : undefined,
    [uid, list],
  );
  const clearOnAuthError = () => {
    show("");
    set([]);
    pick("");
    warn("Access denied");
  };
  return (
    <>
      <section>
        Isolated staging · Synthetic data only ·{" "}
        {cfg.scan ? "Scan enabled" : "Scan disabled"}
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
                  warn("Sign-in failed"),
                )
              }
            >
              Sign in with Google
            </button>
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
                update((n) => n + 1);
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
                  update((n) => n + 1);
                  warn("");
                } catch (e) {
                  if (isAuthError(e)) {
                    clearOnAuthError();
                    return;
                  }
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
        {error && (
          <p role="alert">
            {error}{" "}
            {uid && (
              <button onClick={() => update((n) => n + 1)}>
                Refresh households
              </button>
            )}
          </p>
        )}
      </section>
      {repo && (
        <Review
          key={uid + selected}
          repo={repo}
          onAuthError={clearOnAuthError}
          scanner={async (file, s) => {
            if (!cfg.scan)
              throw Error("Receipt scanning is disabled for staging");
            return scan(file, s, {
              Authorization: "Bearer " + (await auth.currentUser!.getIdToken()),
              "X-Household": selected,
            });
          }}
        />
      )}
    </>
  );
}
