import assert from "node:assert/strict";
export function settings(env: NodeJS.ProcessEnv) {
  const {
    SC_PROJECT: project,
    SC_ORIGIN: origin,
    SC_WEB_KEY: webKey,
    SC_LOOKUP_KEY: lookupKey,
    SC_USERS: users,
    SC_MODEL: model,
    SC_GEMINI_KEY: gemini,
  } = env;
  assert(env.NODE_ENV === "production" && env.SC_MODE === "isolated-staging");
  assert(
    !Object.keys(env).some((k) =>
      /EMULATOR|FIREBASE_CONFIG|PRIVATE_KEY|GOOGLE_APPLICATION_CREDENTIALS|UNIVERSE_DOMAIN|GOOGLE_API_USE|FIREBASE_AUTH_HOST|GCE_METADATA|GCLOUD_PROJECT|GOOGLE_AUTH|CLOUDSDK|APPDATA|GOOGLE_CLOUD_UNIVERSE/.test(
        k,
      ),
    ),
  );
  assert(
    project &&
      /^sc-stage-[a-z0-9]{6,20}$/.test(project) &&
      project === env.GOOGLE_CLOUD_PROJECT,
  );
  assert(
    origin &&
      /^https:\/\/stage-[a-z0-9-]+\.[a-z0-9.-]+\.[a-z]{2,}$/.test(origin) &&
      new URL(origin).origin === origin,
  );
  assert(webKey && /^AIza[\w-]{35}$/.test(webKey));
  if (lookupKey !== undefined) assert(/^AIza[\w-]{35}$/.test(lookupKey));
  assert(users && /^[\w-]{6,128}(,[\w-]{6,128}){0,19}$/.test(users));
  if (gemini || model)
    assert(
      env.SC_SCAN_APPROVED === "yes" &&
        gemini &&
        model &&
        /^gemini-[a-z0-9.-]+$/.test(model),
    );
  return {
    project,
    origin,
    webKey,
    lookupKey: lookupKey ?? webKey,
    users: users.split(","),
    model,
    gemini,
  };
}
export type Settings = ReturnType<typeof settings>;
