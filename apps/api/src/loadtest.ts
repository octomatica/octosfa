// Load-test project (task 7.14, ADR-0093): the project of the RFC-0 scale on a temporary stand,
// built through the admin API as a Project admin would build it — a client, a project, a team of
// 1000 field workers under supervisors, 50 outlets each on a weekly route of 10 a day, the SKU,
// lists and visit template of the demo set (`demo/`). The history of visits is written by SQL
// afterwards (`infra/loadtest/history.sql`); the visits of the evening peak are built here by the
// demo-visit tool (ADR-0077) and sent later by k6 (`captureVisits`).
//
// Never on production or staging: the commands refuse to run outside `LOADTEST_ENVIRONMENTS`.
import type { App } from "./app.ts";
import { SURFACES } from "./app.ts";
import { addDays, type DemoVisitSummary, seedDemoVisits } from "./demo-visits.ts";

/** `SENTRY_ENVIRONMENT` of the stand (unset — `local`). */
export const LOADTEST_ENVIRONMENTS: readonly string[] = ["local", "loadtest"];

const ADMIN = SURFACES.admin.prefix;
const DOMAIN = "loadtest.example";
/** Imports of users take at most 300 rows a file (ADR-0052 п. 2); outlets and rules 20 000. */
const USERS_PER_FILE = 300;
const ROWS_PER_FILE = 20_000;
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"] as const;

export interface LoadSetupDeps {
  app: App;
  /** An admin access token of the account (operator tokens, ADR-0077 п. 4). */
  token(email: string): Promise<string>;
  /** A file of the demo set by name. */
  demo(file: string): Buffer;
  /** The daily plan expansion (`plans.expandAll`). */
  expandPlans(): Promise<unknown>;
  log(line: string): void;
}

export interface LoadSetupOptions {
  /** Platform admin who creates the client and the project. */
  platformAdmin: string;
  tenant: string;
  project: string;
  workers: number;
  /** Outlets of each field worker; a tenth of them each working day. */
  outletsPerWorker: number;
  /** First day of the plan rules: before the history, so the past days have a plan. */
  validFrom: string;
}

export interface LoadProject {
  tenantId: string;
  projectId: string;
  /** Email of the Project admin the report scenarios sign in as. */
  projectAdmin: string;
  /** Passwords of the new accounts (field workers, supervisors, the Project admin). */
  credentials: { email: string; password: string }[];
}

/** Outlet chains of the demo set (`demo/README.md` «Точки») with their share of a city. */
const CHAINS = [
  { chain: "Grand Basket", format: "Hypermarket", share: 0.08 },
  { chain: "FreshWay", format: "Supermarket", share: 0.2 },
  { chain: "Family Market", format: "Supermarket", share: 0.18 },
  { chain: "Corner Daily", format: "Convenience", share: 0.22 },
  { chain: "Nook 24", format: "Convenience", share: 0.13 },
  { chain: "", format: "Traditional", share: 0.19 },
] as const;

/** Cities where the field workers live; a worker's outlets are all in one city. */
const CITIES = [
  { name: "Warszawa", region: "Mazowieckie", lat: 52.23, lon: 21.01 },
  { name: "Kraków", region: "Małopolskie", lat: 50.06, lon: 19.94 },
  { name: "Łódź", region: "Łódzkie", lat: 51.76, lon: 19.46 },
  { name: "Wrocław", region: "Dolnośląskie", lat: 51.11, lon: 17.03 },
  { name: "Poznań", region: "Wielkopolskie", lat: 52.41, lon: 16.93 },
  { name: "Gdańsk", region: "Pomorskie", lat: 54.35, lon: 18.65 },
  { name: "Szczecin", region: "Zachodniopomorskie", lat: 53.43, lon: 14.55 },
  { name: "Lublin", region: "Lubelskie", lat: 51.25, lon: 22.57 },
] as const;

const pad = (n: number, width: number) => String(n).padStart(width, "0");
export const workerEmail = (n: number) => `fw${pad(n, 4)}@${DOMAIN}`;
const supervisorEmail = (n: number) => `sup${pad(n, 3)}@${DOMAIN}`;
const outletCode = (n: number) => `LT-${pad(n, 6)}`;

/** CSV with a header; values here have no commas or quotes. */
const csv = (header: string, rows: readonly string[]) =>
  Buffer.from(`${header}\n${rows.join("\n")}\n`).toString("base64");

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** The chain whose share covers `x` in [0, 1) when the shares are laid end to end. */
function chainAt(x: number): (typeof CHAINS)[number] {
  let acc = 0;
  for (const c of CHAINS) {
    acc += c.share;
    if (x < acc) return c;
  }
  return CHAINS[CHAINS.length - 1] as (typeof CHAINS)[number];
}

/** The outlets of the project: worker by worker, chain by the shares above, ~10 % without a point. */
export function loadOutlets(workers: number, perWorker: number): string[] {
  const rows: string[] = [];
  for (let w = 1; w <= workers; w++) {
    const city = CITIES[w % CITIES.length] ?? CITIES[0];
    for (let k = 0; k < perWorker; k++) {
      const n = (w - 1) * perWorker + k + 1;
      // A fixed walk over the shares: the same outlet gets the same chain in every run.
      const x = (((n * 0.618_033_988_75) % 1) + 1) % 1;
      const c = chainAt(x);
      const located = n % 10 !== 0;
      const lat = city.lat + (((n * 37) % 200) - 100) / 1000;
      const lon = city.lon + (((n * 53) % 200) - 100) / 1000;
      const street = `Street ${1 + (n % 97)} ${1 + (n % 151)}`;
      rows.push(
        [
          outletCode(n),
          `${c.chain || "Sklep"} ${city.name} ${street}`,
          street,
          city.name,
          city.region,
          c.chain,
          c.chain ? "Modern trade" : "Traditional trade",
          located ? lat.toFixed(5) : "",
          located ? lon.toFixed(5) : "",
          c.format,
          ["A", "B", "C"][n % 3],
        ].join(","),
      );
    }
  }
  return rows;
}

/** Weekly route of every worker: a tenth of the outlets each working day, in order. */
export function loadPlanRules(workers: number, perWorker: number, validFrom: string): string[] {
  const perDay = Math.max(1, Math.ceil(perWorker / WEEKDAYS.length));
  const rows: string[] = [];
  for (let w = 1; w <= workers; w++) {
    for (let k = 0; k < perWorker; k++) {
      const day = WEEKDAYS[Math.floor(k / perDay) % WEEKDAYS.length];
      rows.push(
        [
          workerEmail(w),
          outletCode((w - 1) * perWorker + k + 1),
          day,
          1,
          (k % perDay) + 1,
          validFrom,
        ].join(","),
      );
    }
  }
  return rows;
}

/** The team: a supervisor per 20 field workers, the Project admin. */
export function loadUsers(workers: number): { supervisors: string[]; rest: string[] } {
  const supervisors: string[] = [];
  const rest = [`pa@${DOMAIN},Load Admin,project_admin,`];
  for (let s = 1; s <= Math.ceil(workers / 20); s++) {
    supervisors.push(`${supervisorEmail(s)},Supervisor ${s},supervisor,`);
  }
  for (let w = 1; w <= workers; w++) {
    rest.push(`${workerEmail(w)},Worker ${w},field_worker,${supervisorEmail(Math.ceil(w / 20))}`);
  }
  return { supervisors, rest };
}

export async function setupLoadProject(
  deps: LoadSetupDeps,
  options: LoadSetupOptions,
): Promise<LoadProject> {
  const token = await deps.token(options.platformAdmin);
  const call = async <T>(
    method: "GET" | "POST" | "PUT" | "PATCH",
    url: string,
    payload?: object,
  ) => {
    const res = await deps.app.inject({
      method,
      url: `${ADMIN}${url}`,
      headers: { authorization: `Bearer ${token}` },
      ...(payload ? { payload } : {}),
    });
    if (res.statusCode >= 300) {
      throw new Error(`${method} ${url}: ${res.statusCode} ${res.body.slice(0, 500)}`);
    }
    return res.json() as T;
  };
  /** An import that must have no row errors. */
  const load = async (url: string, content: string, what: string) => {
    const result = await call<{ errors?: unknown[] }>("POST", url, {
      format: "csv",
      content_base64: content,
    });
    if (result.errors && result.errors.length > 0) {
      throw new Error(`${what}: ${JSON.stringify(result.errors.slice(0, 5))}`);
    }
    return result;
  };

  const tenant = await call<{ id: string }>("POST", "/tenants", { name: options.tenant });
  const project = await call<{ id: string }>("POST", `/tenants/${tenant.id}/projects`, {
    name: options.project,
    timezone: "Europe/Warsaw",
  });
  const p = `/projects/${project.id}`;
  deps.log(`project ${project.id}`);

  const credentials: LoadProject["credentials"] = [];
  const users = loadUsers(options.workers);
  for (const file of [
    ...chunks(users.supervisors, USERS_PER_FILE),
    ...chunks(users.rest, USERS_PER_FILE),
  ]) {
    const result = (await load(
      `${p}/users/import`,
      csv("email,name,role,supervisor_email", file),
      "users",
    )) as { credentials: { email: string; password: string }[] };
    credentials.push(...result.credentials);
  }
  deps.log(`${credentials.length} accounts`);

  const outlets = loadOutlets(options.workers, options.outletsPerWorker);
  for (const file of chunks(outlets, ROWS_PER_FILE)) {
    await load(
      `${p}/outlets/import`,
      csv(
        "external_code,name,address,city,region,chain,channel,latitude,longitude,Format,Category",
        file,
      ),
      "outlets",
    );
  }
  deps.log(`${outlets.length} outlets`);

  await load(`${p}/products/import`, deps.demo("products.csv").toString("base64"), "products");
  const focus = await call<{ id: string }>("POST", `${p}/product-lists`, {
    key: "focus_sku",
    name: "Focus SKU",
    kind: "static",
  });
  await load(
    `${p}/product-lists/${focus.id}/import`,
    deps.demo("focus-sku.csv").toString("base64"),
    "focus list",
  );
  const matrix = await call<{ id: string }>("POST", `${p}/product-lists`, {
    key: "main_matrix",
    name: "Main matrix",
    kind: "matrix",
  });
  // Rules by outlet code name demo outlets: the load project has none of them.
  const rules = deps
    .demo("main-matrix.csv")
    .toString("utf8")
    .split(/\r?\n/)
    .filter((line, i) => i === 0 || (line !== "" && line.split(",")[1] === ""));
  await load(
    `${p}/product-lists/${matrix.id}/import`,
    Buffer.from(rules.join("\n")).toString("base64"),
    "matrix",
  );

  const draft = await call<{ revision: number }>("GET", `${p}/config-draft`);
  const saved = await call<{ revision: number }>("PUT", `${p}/config-draft`, {
    revision: draft.revision,
    document: JSON.parse(deps.demo("visit-template.json").toString("utf8")),
  });
  await call("POST", `${p}/config-draft/publish`, { revision: saved.revision });

  const plan = loadPlanRules(options.workers, options.outletsPerWorker, options.validFrom);
  for (const file of chunks(plan, ROWS_PER_FILE)) {
    await load(
      `${p}/plan-rules/import`,
      csv("user_email,outlet_code,weekdays,cycle_weeks,position,valid_from", file),
      "plan rules",
    );
  }
  deps.log(`${plan.length} plan rules`);
  await call("PATCH", `${p}/report-settings`, { rrp: "rrp" });
  await deps.expandPlans();
  return { tenantId: tenant.id, projectId: project.id, projectAdmin: `pa@${DOMAIN}`, credentials };
}

/** The last working day before `today`: the day of the visits k6 sends in the evening peak. */
export function peakDay(today: string): string {
  let day = addDays(today, -1);
  for (;;) {
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
    if (weekday !== 0 && weekday !== 6) return day;
    day = addDays(day, -1);
  }
}

/**
 * The visits of every field worker on `day`, built and checked by the demo-visit tool without being
 * sent: each goes to `write` as `{ email, visit_id, body }`, the request k6 makes later.
 */
export function captureVisits(
  deps: Omit<Parameters<typeof seedDemoVisits>[0], "upload" | "capture">,
  options: { projectId: string; adminEmail: string; day: string },
  realNow: Date,
  write: (visit: { email: string; visit_id: string; body: Record<string, unknown> }) => void,
): Promise<DemoVisitSummary> {
  return seedDemoVisits(
    {
      ...deps,
      async capture(email, visitId, body) {
        write({ email, visit_id: visitId, body });
      },
    },
    {
      projectId: options.projectId,
      adminEmail: options.adminEmail,
      days: 1,
      lastDay: options.day,
      seed: "loadtest",
    },
    realNow,
  );
}
