// A release of the app in the server's list, through the admin API as the Platform admin of the
// stand: S7-6 (flows/06_update_available.yaml) adds a version above the app's own so the phone gets
// «Update available», and withdraws it at the end so the other flows see no strip. Runs in Maestro
// on the host, not on the phone. Repeatable on the same stand: an existing row is changed.
//
// env: API_URL, PLATFORM_EMAIL, PASSWORD, VERSION, STATUS = released | withdrawn.

function call(method, path, token, body) {
  const options = { method: method, headers: { "Content-Type": "application/json" } };
  if (token) options.headers.Authorization = "Bearer " + token;
  if (body) options.body = JSON.stringify(body);
  const url = API_URL + "/api/admin/v1" + path;
  const r = http.request(url, options);
  if (!r.ok) throw new Error(method + " " + path + ": HTTP " + r.status + " " + r.body);
  return json(r.body);
}

const token = call("POST", "/auth/login", null, { email: PLATFORM_EMAIL, password: PASSWORD })
  .access_token;
const found = call("GET", "/app-releases", token).releases.filter((r) => r.version === VERSION);
if (found.length > 0) {
  call("PATCH", "/app-releases/" + found[0].id, token, { status: STATUS });
} else {
  call("POST", "/app-releases", token, {
    version: VERSION,
    // Far above the builds of the app (pubspec.yaml) and of the stand's own release.
    build: 9999,
    platforms: ["android", "ios"],
    status: STATUS,
    released_at: new Date().toISOString().slice(0, 10),
    notes: "Maestro flow S7-6",
  });
}
