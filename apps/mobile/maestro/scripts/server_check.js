// What the server stored, read through the admin API as the project admin of the stand, as Server
// in integration_test/sync_stack.dart. Runs in Maestro on the host, not on the phone. Waits up to
// 60 s for the app to send, then fails with what it saw.
//
// env: API_URL, ADMIN_EMAIL, PASSWORD, PROJECT_ID, SINCE (now.js), CHECK = cancelled | gallery.

function signIn() {
  const r = http.post(API_URL + "/api/admin/v1/auth/login", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: PASSWORD }),
  });
  if (!r.ok) throw new Error("admin sign-in: HTTP " + r.status);
  return json(r.body).access_token;
}

const token = signIn();

function get(path) {
  const r = http.get(API_URL + "/api/admin/v1/projects/" + PROJECT_ID + path, {
    headers: { Authorization: "Bearer " + token },
  });
  if (!r.ok) throw new Error("GET " + path + ": HTTP " + r.status);
  return json(r.body);
}

/** Visits of this flow: started after SINCE (less a minute of clock skew), newest first. */
function visits(status) {
  const since = Date.parse(SINCE) - 60 * 1000;
  return get("/visits?limit=200&status=" + status).visits.filter(
    (v) => Date.parse(v.started_at) >= since,
  );
}

/** Null when the server has what the flow expects; otherwise what is missing. */
function problem() {
  if (CHECK === "cancelled") {
    const found = visits("cancelled");
    if (found.length !== 1) return "cancelled visits of the flow: " + found.length + ", expected 1";
    const v = get("/visits/" + found[0].id);
    if (!v.cancel_reason || v.cancel_reason.key !== "outlet_closed") {
      return "cancel reason: " + JSON.stringify(v.cancel_reason);
    }
    if (v.answers.length !== 0 || v.photos.length !== 0) {
      return "a cancelled visit with " + v.answers.length + " answers, " + v.photos.length + " photos";
    }
    return null;
  }
  if (CHECK === "gallery") {
    const found = visits("completed");
    if (found.length !== 1) return "completed visits of the flow: " + found.length + ", expected 1";
    const photos = get("/visits/" + found[0].id).photos;
    if (photos.length !== 1) return "photos: " + photos.length + ", expected 1";
    const p = photos[0];
    if (p.source !== "gallery") return "photo source: " + p.source;
    if (p.status !== "uploaded") return "photo status: " + p.status;
    if (!p.taken_at.startsWith("2026-10-01")) return "photo taken_at: " + p.taken_at;
    return null;
  }
  throw new Error("unknown CHECK: " + CHECK);
}

// Maestro's JavaScript has no timers: a busy wait between polls of the API.
function pause(ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    // waiting
  }
}

const deadline = Date.now() + 60 * 1000;
let missing = problem();
while (missing !== null) {
  if (Date.now() > deadline) throw new Error(CHECK + ": " + missing);
  pause(2000);
  missing = problem();
}
