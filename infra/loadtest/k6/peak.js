// Evening peak of RFC-0 «Масштаб» (task 7.14, ADR-0093): every field worker's phone comes online
// once within the hour and sends the visits of the day (10 each), then pulls its plan. The visits
// are those `loadtest-setup` built and checked (visits.ndjson); the passwords are its
// credentials.csv. Phones sign in during the first 10 minutes (tag `login`, not part of the peak),
// the hour of sends follows. How fast visits reach the reports is measured in the database
// afterwards (`run.sh`: fact_visit.refreshed_at − visit.received_at).
//   k6 run -e API=http://api:3000 -e PROJECT=<id> -e DATA=/data [-e WARMUP_MIN=10] [-e PEAK_MIN=60] peak.js
import { check, sleep } from "k6";
import { SharedArray } from "k6/data";
import exec from "k6/execution";
import http from "k6/http";

const API = `${__ENV.API}/api/mobile/v1`;
const PROJECT = __ENV.PROJECT;
const WARMUP = Number(__ENV.WARMUP_MIN || 10) * 60;
const PEAK = Number(__ENV.PEAK_MIN || 60) * 60;

/** One entry per phone: its email, password and the bodies of its visits as JSON text. */
const phones = new SharedArray("phones", () => {
  const passwords = new Map(
    open(`${__ENV.DATA}/credentials.csv`)
      .split("\n")
      .slice(1)
      .filter((line) => line !== "")
      .map((line) => line.split(",")),
  );
  const visits = new Map();
  for (const line of open(`${__ENV.DATA}/visits.ndjson`).split("\n")) {
    if (line === "") continue;
    const v = JSON.parse(line);
    if (!visits.has(v.email)) visits.set(v.email, []);
    visits.get(v.email).push({ id: v.visit_id, body: JSON.stringify(v.body) });
  }
  return [...visits.entries()].map(([email, list]) => ({
    email,
    password: passwords.get(email),
    visits: list,
  }));
});

export const options = {
  scenarios: {
    evening: {
      executor: "per-vu-iterations",
      vus: phones.length,
      iterations: 1,
      maxDuration: `${Math.ceil((WARMUP + PEAK) / 60) + 15}m`,
    },
  },
  thresholds: {
    "checks{target:visit_put}": ["rate>0.999"],
    "checks{target:pull}": ["rate>0.99"],
  },
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"],
};

const JSON_HEADERS = { "content-type": "application/json" };

export default function () {
  const phone = phones[exec.vu.idInTest - 1];
  const started = Date.now();
  sleep(Math.random() * (WARMUP - 30));
  let session = signIn(phone);

  // The phone comes online at a random moment of the hour.
  const online = WARMUP + Math.random() * PEAK;
  sleep(Math.max(0, online - (Date.now() - started) / 1000));

  for (const v of phone.visits) {
    if (Date.now() - session.at > 10 * 60 * 1000) session = refresh(session);
    const res = http.put(`${API}/projects/${PROJECT}/visits/${v.id}`, v.body, {
      headers: headers(session),
      tags: { target: "visit_put" },
    });
    check(
      res,
      { "visit accepted": (r) => r.status === 201 || r.status === 200 },
      { target: "visit_put" },
    );
  }
  const pull = http.post(
    `${API}/projects/${PROJECT}/sync/pull`,
    JSON.stringify({ streams: { plans: { cursor: null } } }),
    { headers: headers(session), tags: { target: "pull" } },
  );
  check(pull, { "pull 200": (r) => r.status === 200 }, { target: "pull" });
}

function headers(session) {
  return {
    ...JSON_HEADERS,
    authorization: `Bearer ${session.access}`,
    "x-app-version": "99.0.0",
    "x-device-time": new Date().toISOString(),
  };
}

function signIn(phone) {
  const res = http.post(
    `${API}/auth/login`,
    JSON.stringify({
      email: phone.email,
      password: phone.password,
      device: {
        device_id: `k6-${phone.email}`,
        model: "k6",
        os_version: "load",
        app_version: "99.0.0",
      },
    }),
    { headers: JSON_HEADERS, tags: { target: "login" } },
  );
  if (res.status !== 200) throw new Error(`login ${phone.email}: ${res.status} ${res.body}`);
  return { access: res.json("access_token"), refresh: res.json("refresh_token"), at: Date.now() };
}

function refresh(session) {
  const res = http.post(`${API}/auth/refresh`, JSON.stringify({ refresh_token: session.refresh }), {
    headers: JSON_HEADERS,
    tags: { target: "refresh" },
  });
  if (res.status !== 200) throw new Error(`refresh: ${res.status} ${res.body}`);
  return { access: res.json("access_token"), refresh: res.json("refresh_token"), at: Date.now() };
}
