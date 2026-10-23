// Report targets of RFC-5 «Предагрегаты и цели по скорости» (task 7.14, ADR-0093): admins of the
// project open reports at the same time. Each request is tagged by what it measures; the p95
// thresholds are the targets, `run.sh` keeps the summary of every tag.
//   k6 run -e API=http://api:3000 -e PROJECT=<id> -e EMAIL=pa@loadtest.example -e PASSWORD=… \
//          [-e DURATION=5m] [-e ADMINS=10] reports.js
// Standard reports: every view of each one over the previous month («Promo»: on PROMO_DATE). «Answers»: the first page of
// 30 days filtered by a chain. Photo report: the first page (60) of 30 days.
import { check, sleep } from "k6";
import http from "k6/http";

const API = `${__ENV.API}/api/admin/v1`;
const PROJECT = __ENV.PROJECT;
const DURATION = __ENV.DURATION || "5m";
const ADMINS = Number(__ENV.ADMINS || 10);
const CHAINS = ["Grand Basket", "FreshWay", "Family Market", "Corner Daily", "Nook 24"];
/** Templates opened by `period`; photos and answers have their own scenarios. */
const MONTHLY = ["plan_completion", "availability", "prices", "team_activity", "tasks", "promo"];
/** «Promo» shows promotions running on a date (`active_on`): the last day of the history. */
const PROMO_DATE = __ENV.PROMO_DATE;

export const options = {
  scenarios: {
    standard: { executor: "constant-vus", vus: ADMINS, duration: DURATION, exec: "standard" },
    answers: {
      executor: "constant-vus",
      vus: Math.max(1, Math.round(ADMINS / 4)),
      duration: DURATION,
      exec: "answers",
    },
    photos: {
      executor: "constant-vus",
      vus: Math.max(1, Math.round(ADMINS / 2)),
      duration: DURATION,
      exec: "photos",
    },
  },
  thresholds: {
    "http_req_duration{target:standard_month}": ["p(95)<2000"],
    "http_req_duration{target:answers_30d}": ["p(95)<5000"],
    "http_req_duration{target:photos_page}": ["p(95)<1000"],
    "checks{target:standard_month}": ["rate>0.99"],
    "checks{target:answers_30d}": ["rate>0.99"],
    "checks{target:photos_page}": ["rate>0.99"],
  },
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"],
};

function login() {
  const res = http.post(
    `${API}/auth/login`,
    JSON.stringify({ email: __ENV.EMAIL, password: __ENV.PASSWORD }),
    { headers: { "content-type": "application/json" }, tags: { target: "login" } },
  );
  if (res.status !== 200) throw new Error(`login: ${res.status} ${res.body}`);
  return res.json("access_token");
}

export function setup() {
  const token = login();
  const res = http.get(`${API}/projects/${PROJECT}/reports`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (res.status !== 200) throw new Error(`reports: ${res.status} ${res.body}`);
  const reports = res.json();
  const byKey = Object.fromEntries(reports.map((r) => [r.template_key, r]));
  for (const r of reports) {
    if (r.missing_params.length > 0) throw new Error(`${r.template_key} is not configured`);
  }
  return {
    monthly: MONTHLY.filter((k) => byKey[k] && (k !== "promo" || PROMO_DATE)).flatMap((k) =>
      byKey[k].views.map((_, view) => ({ id: byKey[k].id, key: k, view })),
    ),
    answers: byKey.answers.id,
  };
}

/** A token per VU, again before the 15 minutes of an access token run out. */
let token = null;
let since = 0;
function auth() {
  if (token === null || Date.now() - since > 10 * 60 * 1000) {
    token = login();
    since = Date.now();
  }
  return { authorization: `Bearer ${token}`, "content-type": "application/json" };
}

const pick = (items) => items[Math.floor(Math.random() * items.length)];
const think = () => sleep(1 + Math.random() * 2);

export function standard(data) {
  const r = pick(data.monthly);
  const res = http.post(
    `${API}/projects/${PROJECT}/reports/${r.id}/run`,
    JSON.stringify(
      r.key === "promo"
        ? { view: r.view, date: PROMO_DATE }
        : {
            view: r.view,
            period: { from: { relative: "prev_month" }, to: { relative: "prev_month" } },
          },
    ),
    { headers: auth(), tags: { target: "standard_month", report: `${r.key}#${r.view}` } },
  );
  check(res, { "standard 200": (x) => x.status === 200 }, { target: "standard_month" });
  think();
}

export function answers(data) {
  const res = http.post(
    `${API}/projects/${PROJECT}/reports/${data.answers}/run`,
    JSON.stringify({
      period: { from: { relative: "last_30_days" }, to: { relative: "last_30_days" } },
      filters: { field: "attr.outlet.chain", op: "eq", value: pick(CHAINS) },
    }),
    { headers: auth(), tags: { target: "answers_30d" } },
  );
  check(res, { "answers 200": (x) => x.status === 200 }, { target: "answers_30d" });
  think();
}

export function photos() {
  const to = new Date(Date.now() - 86_400_000);
  const from = new Date(to.getTime() - 29 * 86_400_000);
  const day = (d) => d.toISOString().slice(0, 10);
  const chain = Math.random() < 0.5 ? `&chain=${encodeURIComponent(pick(CHAINS))}` : "";
  const res = http.get(
    `${API}/projects/${PROJECT}/photo-report?from=${day(from)}&to=${day(to)}&limit=60${chain}`,
    { headers: auth(), tags: { target: "photos_page" } },
  );
  check(res, { "photos 200": (x) => x.status === 200 }, { target: "photos_page" });
  think();
}
