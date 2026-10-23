// Demo visits of staging (task 5.15, ADR-0077): two weeks of past work of the demo field workers,
// so that the reports of slice 5 have something to show. The tool plays a phone of every field
// worker through the mobile API of an in-process app whose clock it moves day by day: each morning
// the plan expansion runs and the phone pulls its plan, outlets and SKU; each planned visit is
// made (or missed, or cancelled) and sent the same day, answers generated from the published
// template and checked by `@sfa/config` before sending. The server accepts them as from a phone:
// plan links, the report events and the photo thumbnails all come from the usual code. Photos go
// up last, by the real clock, as a phone uploads them after its visits.
//
// Everything is derived from a seed and the names of things (users, outlets, dates), so a rerun
// sends the same visits and the server answers «already accepted».
import { createHash } from "node:crypto";
import {
  type Answer,
  computeVisibility,
  conditionAttributes,
  type Product,
  parseVisitConfig,
  productSnapshot,
  type Question,
  type Template,
  templateApplies,
  validateAnswers,
  visibilityKey,
} from "@sfa/config";
import type { App } from "./app.ts";
import { SURFACES } from "./app.ts";

/**
 * Environments the tool runs in (`SENTRY_ENVIRONMENT`, unset — `local`): demo visits in a project
 * of a real client are removed only by deleting data (ADR-0077 п. 7).
 */
export const DEMO_ENVIRONMENTS: readonly string[] = ["local", "staging"];

export interface DemoClock {
  now(): Date;
  set(at: Date): void;
}

export interface DemoPhotos {
  /** Shelf before the work: gaps, untidy. */
  before: readonly Buffer[];
  /** Shelf after the work. */
  after: readonly Buffer[];
  /** Anything else: POS materials and the like. */
  other: readonly Buffer[];
}

export interface DemoVisitDeps {
  app: App;
  clock: DemoClock;
  /** The daily plan expansion of the project, on the clock (`plans.expandAll`). */
  expandPlans(): Promise<unknown>;
  /** An access token of the account by email, valid on the clock. */
  token(email: string, app: "admin" | "mobile"): Promise<string>;
  /** PUT of the photo bytes to a presigned link of the API; unset — photos are not uploaded. */
  upload?:
    | ((url: string, headers: Record<string, string>, body: Buffer) => Promise<void>)
    | undefined;
  photos: DemoPhotos;
  /**
   * Set — visits are built and checked but not sent: each goes here instead of `PUT /visits`, as
   * accepted (the load test sends them later, ADR-0093).
   */
  capture?:
    | ((email: string, visitId: string, body: Record<string, unknown>) => Promise<void>)
    | undefined;
  /** One line of progress for the operator. */
  log(line: string): void;
}

export interface DemoVisitOptions {
  projectId: string;
  /** Project admin whose admin API calls set the plan back and list the existing visits. */
  adminEmail: string;
  /** Field workers to play; unset — every active field worker of the project with a plan rule. */
  workers?: readonly string[] | undefined;
  /** How many past days, ending yesterday of the project. */
  days: number;
  /** Last of the days; default — yesterday of the project. */
  lastDay?: string | undefined;
  seed: string;
}

export interface DemoVisitSummary {
  days: string[];
  workers: string[];
  /** Plan rules whose `valid_from` moved back to the first day. */
  rulesMoved: number;
  /** One-off rules and rules starting after today: not moved. */
  rulesKept: number;
  completed: number;
  cancelled: number;
  unplanned: number;
  /** Planned visits left without a visit on purpose («not done» in the reports). */
  missed: number;
  /** Planned visits skipped because the worker already has a visit there that day. */
  existing: number;
  /** Visits the server already had (a rerun). */
  repeated: number;
  /** Visits the server had with other content (a rerun of another version): left as they were. */
  kept: number;
  /** Photos of the sent visits, and those of them uploaded. */
  photosTaken: number;
  photos: number;
  failures: string[];
}

const MOBILE = SURFACES.mobile.prefix;
const ADMIN = SURFACES.admin.prefix;
/** Newer than any minimum version of the server (ADR-0044): pull never answers 426. */
const APP_VERSION = "99.0.0";

// --- Determinism --------------------------------------------------------------------------------

const digest = (key: string) => createHash("sha256").update(key).digest();

/** Mulberry32 seeded by the key. */
export function random(key: string): () => number {
  let a = digest(key).readUInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A version 4 UUID made of the key: the same key gives the same id. */
export function stableUuid(key: string): string {
  const b = digest(key);
  b[6] = ((b[6] as number) & 0x0f) | 0x40;
  b[8] = ((b[8] as number) & 0x3f) | 0x80;
  const h = b.subarray(0, 16).toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const between = (rnd: () => number, lo: number, hi: number) => lo + (hi - lo) * rnd();
const int = (rnd: () => number, lo: number, hi: number) => Math.floor(between(rnd, lo, hi + 1));
const pick = <T>(rnd: () => number, items: readonly T[]): T =>
  items[Math.floor(rnd() * items.length)] as T;

// --- Dates in the project's zone ----------------------------------------------------------------

/** `YYYY-MM-DD` of the instant in the zone. */
export function localDate(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/** Minutes the zone is ahead of UTC at the instant. */
function offsetMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  }).formatToParts(at);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"));
  return Math.round((asUtc - Math.floor(at.getTime() / 60_000) * 60_000) / 60_000);
}

/** The instant of the local time `minutes` after midnight of `date` in the zone. */
export function zonedTime(date: string, minutes: number, timeZone: string): Date {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const wall = Date.UTC(y, m - 1, d) + minutes * 60_000;
  let at = new Date(wall - offsetMinutes(new Date(wall), timeZone) * 60_000);
  at = new Date(wall - offsetMinutes(at, timeZone) * 60_000);
  return at;
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** ISO weekday, 1 = Monday. */
const weekday = (date: string) => {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
};

const minutesLater = (at: Date, minutes: number) => new Date(at.getTime() + minutes * 60_000);

// --- The phone ----------------------------------------------------------------------------------

interface SyncOutlet {
  id: string;
  external_code: string;
  name: string;
  city: string | null;
  region: string | null;
  chain: string | null;
  channel: string | null;
  latitude: number | null;
  longitude: number | null;
  timezone: string;
  attributes: Record<string, string>;
  active: boolean;
  own: boolean;
}

interface SyncProduct {
  id: string;
  external_code: string;
  name: string;
  brand: string | null;
  category: string | null;
  attributes: Record<string, string>;
  active: boolean;
}

interface SyncList {
  id: string;
  key: string;
  kind: "static" | "matrix";
  active: boolean;
  product_ids: string[];
}

interface SyncAssortment {
  list_id: string;
  outlet_id: string;
  product_id: string;
  active: boolean;
}

/** A plan rule as the admin API lists it; `weekdays: null` — a one-off visit on `valid_from`. */
interface PlanRule {
  id: string;
  valid_from: string;
  weekdays: number[] | null;
}

interface SyncPlannedVisit {
  id: string;
  user_id: string;
  outlet_id: string;
  date: string;
  template_key: string | null;
  position: number | null;
  active: boolean;
}

/** What the phone of a worker has after its morning pull. */
interface PhoneData {
  configVersion: number;
  templates: Template[];
  cancelReasons: string[];
  outlets: Map<string, SyncOutlet>;
  products: Map<string, SyncProduct>;
  lists: Map<string, SyncList>;
  /** Product ids of a matrix list at an outlet: `${listId}|${outletId}`. */
  assortment: Map<string, string[]>;
  plans: SyncPlannedVisit[];
}

type Point = { latitude: number; longitude: number; accuracy_m: number };

interface PullPage<T> {
  records: T[];
  next_cursor: string | null;
  has_more: boolean;
  scope_changed: boolean;
}

interface PullAnswer<T> {
  config_version: number | null;
  settings: { cancel_reasons: { key: string; active: boolean }[] };
  streams: Record<string, PullPage<T>>;
}

interface PendingPhoto {
  id: string;
  questionKey: string;
  worker: string;
  /** Of a visit accepted in an earlier run, whose photos may have been other ones. */
  known: boolean;
}

class Run {
  private readonly deps: DemoVisitDeps;
  private readonly options: DemoVisitOptions;
  private readonly tokens = new Map<string, { token: string; at: number }>();
  private readonly configs = new Map<number, Template[]>();
  readonly pending: PendingPhoto[] = [];
  readonly summary: DemoVisitSummary;

  constructor(deps: DemoVisitDeps, options: DemoVisitOptions) {
    this.deps = deps;
    this.options = options;
    this.summary = {
      days: [],
      workers: [],
      rulesMoved: 0,
      rulesKept: 0,
      completed: 0,
      cancelled: 0,
      unplanned: 0,
      missed: 0,
      existing: 0,
      repeated: 0,
      kept: 0,
      photosTaken: 0,
      photos: 0,
      failures: [],
    };
  }

  /** A token of the account valid on the clock; a new one after 10 minutes of the clock. */
  private async auth(email: string, app: "admin" | "mobile"): Promise<string> {
    const now = this.deps.clock.now().getTime();
    const cached = this.tokens.get(`${app}|${email}`);
    if (cached && Math.abs(now - cached.at) < 10 * 60_000) return cached.token;
    const token = await this.deps.token(email, app);
    this.tokens.set(`${app}|${email}`, { token, at: now });
    return token;
  }

  async call(
    as: { email: string; app: "admin" | "mobile" },
    method: "GET" | "POST" | "PUT" | "PATCH",
    url: string,
    payload?: object,
    headers: Record<string, string> = {},
  ): Promise<{ statusCode: number; json(): unknown; body: string }> {
    const prefix = as.app === "admin" ? ADMIN : MOBILE;
    return this.deps.app.inject({
      method,
      url: `${prefix}${url}`,
      headers: {
        authorization: `Bearer ${await this.auth(as.email, as.app)}`,
        ...(as.app === "mobile"
          ? { "x-app-version": APP_VERSION, "x-device-time": this.deps.clock.now().toISOString() }
          : {}),
        ...headers,
      },
      ...(payload ? { payload } : {}),
    });
  }

  private admin(method: "GET" | "PATCH", url: string, payload?: object) {
    return this.call({ email: this.options.adminEmail, app: "admin" }, method, url, payload);
  }

  private async ok<T>(
    res: Promise<{ statusCode: number; json(): unknown; body: string }>,
    what: string,
  ): Promise<T> {
    const r = await res;
    if (r.statusCode >= 300) throw new Error(`${what}: ${r.statusCode} ${r.body.slice(0, 500)}`);
    return r.json() as T;
  }

  // --- Setup ------------------------------------------------------------------------------------

  async project(): Promise<{ timezone: string }> {
    return this.ok(this.admin("GET", `/projects/${this.options.projectId}`), "the project");
  }

  /** The field workers to play and their ids. */
  async workers(): Promise<{ id: string; email: string }[]> {
    const users = await this.ok<{ id: string; email: string; role: string }[]>(
      this.admin(
        "GET",
        `/projects/${this.options.projectId}/users?role=field_worker&status=active`,
      ),
      "the field workers",
    );
    const wanted = this.options.workers?.map((e) => e.toLowerCase());
    const chosen: { id: string; email: string }[] = [];
    for (const u of users) {
      if (wanted && !wanted.includes(u.email.toLowerCase())) continue;
      if (!wanted && (await this.rules(u.id)).length === 0) continue;
      chosen.push({ id: u.id, email: u.email });
    }
    for (const email of wanted ?? []) {
      if (!chosen.some((u) => u.email.toLowerCase() === email)) {
        throw new Error(`${email} is not an active field worker of the project`);
      }
    }
    // The server lists them by activity; a rerun walks them in the same order.
    return chosen.sort((a, b) => a.email.localeCompare(b.email));
  }

  private async rules(userId: string): Promise<PlanRule[]> {
    const rules: PlanRule[] = [];
    for (let offset = 0; ; offset += 200) {
      const page = await this.ok<{ total: number; rules: PlanRule[] }>(
        this.admin(
          "GET",
          `/projects/${this.options.projectId}/plan-rules?user_id=${userId}&active=true&limit=200&offset=${offset}`,
        ),
        "the plan rules",
      );
      rules.push(...page.rules);
      if (rules.length >= page.total || page.rules.length === 0) return rules;
    }
  }

  /**
   * Repeating rules that started within the days start on `first`: the past days get their plan.
   * A one-off rule (its `valid_from` is the day of the visit, ADR-0039) and a rule that starts
   * after today stay as they are.
   */
  async movePlanBack(workers: { id: string }[], first: string, today: string): Promise<void> {
    for (const w of workers) {
      for (const rule of await this.rules(w.id)) {
        if (rule.valid_from <= first) continue;
        if (rule.weekdays === null || rule.valid_from > today) {
          this.summary.rulesKept++;
          continue;
        }
        await this.ok(
          this.admin("PATCH", `/projects/${this.options.projectId}/plan-rules/${rule.id}`, {
            valid_from: first,
          }),
          `plan rule ${rule.id}`,
        );
        this.summary.rulesMoved++;
      }
    }
  }

  /**
   * Visits of the worker on the day by outlet: an outlet with a visit made on a phone gets no
   * second one; the tool's own visits from an earlier run are not sent again (`repeated`).
   */
  async visited(worker: { id: string }, date: string): Promise<Map<string, Set<string>>> {
    const page = await this.ok<{ visits: { id: string; outlet: { id: string } }[] }>(
      this.admin(
        "GET",
        `/projects/${this.options.projectId}/visits?from=${date}&to=${date}&user_id=${worker.id}&limit=200`,
      ),
      "the visits of the day",
    );
    const byOutlet = new Map<string, Set<string>>();
    for (const v of page.visits) {
      const ids = byOutlet.get(v.outlet.id) ?? new Set<string>();
      ids.add(v.id);
      byOutlet.set(v.outlet.id, ids);
    }
    return byOutlet;
  }

  // --- The morning pull -------------------------------------------------------------------------

  private async stream<T>(
    email: string,
    name: string,
  ): Promise<{ records: T[]; config: number | null; cancelReasons: string[] }> {
    const records: T[] = [];
    let cursor: string | null = null;
    let config: number | null = null;
    let cancelReasons: string[] = [];
    for (let page = 0; page < 1000; page++) {
      const res: PullAnswer<T> = await this.ok<PullAnswer<T>>(
        this.call(
          { email, app: "mobile" },
          "POST",
          `/projects/${this.options.projectId}/sync/pull`,
          { streams: { [name]: { cursor } } },
        ),
        `pull ${name}`,
      );
      config = res.config_version;
      cancelReasons = res.settings.cancel_reasons.filter((r) => r.active).map((r) => r.key);
      const s: PullPage<T> | undefined = res.streams[name];
      if (!s) throw new Error(`pull ${name}: no stream in the answer`);
      if (s.scope_changed) {
        records.length = 0;
        cursor = null;
        continue;
      }
      records.push(...s.records);
      if (!s.has_more) return { records, config, cancelReasons };
      cursor = s.next_cursor;
    }
    throw new Error(`pull ${name}: no end`);
  }

  async pull(email: string): Promise<PhoneData> {
    const outlets = await this.stream<SyncOutlet>(email, "outlets");
    const products = await this.stream<SyncProduct>(email, "products");
    const lists = await this.stream<SyncList>(email, "product_lists");
    const assortment = await this.stream<SyncAssortment>(email, "outlet_assortment");
    const plans = await this.stream<SyncPlannedVisit>(email, "plans");
    const version = plans.config;
    if (version === null) throw new Error("the project has no published visit config");
    let templates = this.configs.get(version);
    if (!templates) {
      const document = await this.ok<unknown>(
        this.call(
          { email, app: "mobile" },
          "GET",
          `/projects/${this.options.projectId}/config/${version}`,
        ),
        `config ${version}`,
      );
      const parsed = parseVisitConfig(document);
      if (!parsed.ok) throw new Error(`config ${version} does not parse`);
      templates = parsed.config.templates;
      this.configs.set(version, templates);
    }
    const byList = new Map<string, string[]>();
    for (const a of assortment.records) {
      if (!a.active) continue;
      const key = `${a.list_id}|${a.outlet_id}`;
      const ids = byList.get(key);
      if (ids) ids.push(a.product_id);
      else byList.set(key, [a.product_id]);
    }
    const active = <T extends { id: string; active: boolean }>(records: T[]) =>
      new Map(records.filter((r) => r.active).map((r) => [r.id, r] as const));
    return {
      configVersion: version,
      templates,
      cancelReasons: plans.cancelReasons,
      outlets: active(outlets.records),
      products: active(products.records),
      lists: new Map(lists.records.filter((l) => l.active).map((l) => [l.key, l] as const)),
      assortment: byList,
      plans: plans.records.filter((p) => p.active),
    };
  }

  // --- Visits -----------------------------------------------------------------------------------

  async send(
    worker: string,
    visitId: string,
    body: Record<string, unknown>,
    what: string,
    known: boolean,
  ): Promise<boolean> {
    // Accepted in an earlier run: not sent again. On another day of the run or after a new version
    // of the template the body differs, and the server would journal a rejection the phone never had.
    if (known) {
      this.summary.repeated++;
      return true;
    }
    if (this.deps.capture) {
      await this.deps.capture(worker, visitId, body);
      return true;
    }
    const res = await this.call(
      { email: worker, app: "mobile" },
      "PUT",
      `/projects/${this.options.projectId}/visits/${visitId}`,
      body,
    );
    if (res.statusCode === 201) return true;
    if (res.statusCode === 200) {
      this.summary.repeated++;
      return true;
    }
    // Sent before with other content (an earlier version of this tool): the server keeps the first.
    if (res.statusCode === 409) {
      this.summary.kept++;
      return false;
    }
    this.summary.failures.push(`${what}: ${res.statusCode} ${res.body.slice(0, 500)}`);
    return false;
  }

  async uploadPhotos(
    upload: (url: string, headers: Record<string, string>, body: Buffer) => Promise<void>,
  ): Promise<void> {
    for (const p of this.pending) {
      const bytes = photoBytes(this.deps.photos, p.questionKey, p.id);
      const file = {
        size_bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      };
      const as = { email: p.worker, app: "mobile" as const };
      const base = `/projects/${this.options.projectId}/photos/${p.id}`;
      try {
        const asked = await this.call(as, "POST", `${base}/upload-url`, file);
        // The visit was made on another day of the run or by another version of the tool: this
        // photo is not one of it. Its own went up then, or wait for the phone that has them.
        if (p.known && asked.statusCode === 404) continue;
        const link = await this.ok<{
          uploaded: boolean;
          url?: string;
          headers?: Record<string, string>;
        }>(Promise.resolve(asked), `upload link of photo ${p.id}`);
        if (!link.uploaded) {
          await upload(link.url ?? "", link.headers ?? {}, bytes);
          await this.ok(this.call(as, "POST", `${base}/complete`, file), `photo ${p.id}`);
        }
        this.summary.photos++;
      } catch (err) {
        this.summary.failures.push(err instanceof Error ? err.message : String(err));
      }
    }
  }
}

function photoBytes(photos: DemoPhotos, questionKey: string, id: string): Buffer {
  const group = questionKey.includes("before")
    ? photos.before
    : questionKey.includes("after")
      ? photos.after
      : photos.other;
  const all = [...photos.before, ...photos.after, ...photos.other];
  const from = group.length > 0 ? group : all;
  return from[digest(id).readUInt32LE(0) % from.length] as Buffer;
}

// --- Answers ------------------------------------------------------------------------------------

const COMMENTS = [
  "Talked to the store manager about the second facing.",
  "Price tags replaced on the bottom shelf.",
  "Delivery expected tomorrow.",
  "Competitor display next to ours.",
  "Shelf cleaned and refilled from the stockroom.",
];

/** Context of the answers of one visit. */
interface VisitScene {
  date: string;
  /** Days before the last day of the run: the last week sees a drop of a few SKU. */
  lastWeek: boolean;
  outlet: SyncOutlet;
  rnd: () => number;
}

/** A few SKU go missing in the last week: the home page shows the OOS growth (ADR-0073). */
const troubled = (productId: string) => digest(`trouble|${productId}`).readUInt8(0) < 8;

/**
 * A SKU an outlet keeps failing to put out: out-of-stock stays with the outlet, as in a real
 * store, instead of a coin toss per visit — otherwise the OOS growth week to week is mostly noise.
 */
const chronic = (outlet: SyncOutlet, productId: string) =>
  digest(`chronic|${outlet.id}|${productId}`).readUInt8(0) <
  ((outlet.attributes.Format ?? "") === "Traditional" ? 24 : 13);

function chainFactor(outlet: SyncOutlet): number {
  const r = random(`chain|${outlet.chain ?? "independent"}`);
  return between(r, 0.94, 1.08);
}

function booleanAnswer(q: Question, scene: VisitScene, product: SyncProduct | undefined): boolean {
  const { rnd } = scene;
  switch (q.key) {
    case "on_shelf": {
      if (!product) return rnd() < 0.9;
      let p = chronic(scene.outlet, product.id) ? 0.3 : 0.985;
      if (troubled(product.id) && scene.lastWeek) p /= 2;
      return rnd() < p;
    }
    case "promo_running":
      return rnd() < 0.35;
    case "planogram_compliant":
      return rnd() < 0.75;
    case "pos_materials_present":
      return rnd() < 0.6;
    default:
      return rnd() < 0.7;
  }
}

function numberAnswer(q: Question & { type: "number" }, scene: VisitScene): number {
  const lo = q.min ?? 0;
  const hi = q.max ?? lo + 100;
  let value: number;
  if (q.key === "facings") value = between(scene.rnd, lo, Math.min(hi, lo + 6));
  else value = between(scene.rnd, lo + (hi - lo) * 0.15, lo + (hi - lo) * 0.6);
  return q.integer ? Math.round(value) : Math.round(value * 10) / 10;
}

function moneyAnswer(
  q: Question & { type: "money" },
  scene: VisitScene,
  product: SyncProduct | undefined,
): string {
  const rrp = Number(product?.attributes.rrp);
  const base = Number.isFinite(rrp) && rrp > 0 ? rrp : between(scene.rnd, 2, 15);
  const promo = q.key.includes("promo") ? 0.8 : 1;
  let value = base * promo * chainFactor(scene.outlet) * between(scene.rnd, 0.97, 1.03);
  const min = Number(q.min ?? "0.01");
  const max = Number(q.max ?? "999999");
  value = Math.min(max, Math.max(min, value));
  // Shelf prices end in 9: 4.49, 4.99.
  return (Math.floor(value * 10) / 10 + 0.09).toFixed(2);
}

function bound(value: string | undefined, date: string, fallback: number): number {
  if (value === undefined) return fallback;
  const relative = /^([+-])([0-9]+)d$/.exec(value);
  if (relative) return Number(relative[1] === "-" ? -Number(relative[2]) : Number(relative[2]));
  return Math.round((Date.parse(value) - Date.parse(date)) / 86_400_000);
}

function dateAnswer(q: Question & { type: "date" }, scene: VisitScene): string {
  const lo = Math.max(bound(q.min, scene.date, -30), 5);
  const hi = Math.min(bound(q.max, scene.date, 365), 60);
  return addDays(scene.date, int(scene.rnd, Math.min(lo, hi), hi));
}

function daterangeAnswer(
  q: Question & { type: "daterange" },
  scene: VisitScene,
): { from: string; to: string } {
  const lo = bound(q.min, scene.date, -30);
  const hi = bound(q.max, scene.date, 90);
  const from = Math.max(lo, -int(scene.rnd, 0, 10));
  const longest = (q.max_days ?? 60) - 1;
  const to = Math.min(hi, from + Math.min(longest, int(scene.rnd, 6, 27)));
  return { from: addDays(scene.date, from), to: addDays(scene.date, Math.max(from, to)) };
}

function selectAnswer(q: Question & { type: "select" }, scene: VisitScene): string {
  // The first option is the usual one: three times as likely as each other.
  const weights = q.options.map((_, i) => (i === 0 ? 3 : 1));
  let r = scene.rnd() * weights.reduce((a, b) => a + b, 0);
  for (const [i, w] of weights.entries()) {
    r -= w;
    if (r < 0) return q.options[i]?.key as string;
  }
  return q.options[0]?.key as string;
}

function multiselectAnswer(q: Question & { type: "multiselect" }, scene: VisitScene): string[] {
  const keys = q.options.map((o) => o.key);
  const lo = Math.max(1, q.min_selected ?? 1);
  const hi = Math.max(lo, Math.min(keys.length, q.max_selected ?? 2));
  const n = int(scene.rnd, lo, hi);
  const chosen = new Set<string>();
  while (chosen.size < n) chosen.add(pick(scene.rnd, keys));
  return keys.filter((k) => chosen.has(k));
}

/** Answers and photos of a completed visit, block by block, question by question. */
function answersOf(
  template: Template,
  scene: VisitScene,
  context: { outlet: Record<string, string>; snapshots: Record<string, Product[]> },
  products: Map<string, SyncProduct>,
  photo: (question: Question & { type: "photo" }) => string[],
): Answer[] {
  const answers: Answer[] = [];
  const commented = scene.rnd() < 0.15;
  for (const block of template.blocks) {
    const skus: (Product | null)[] =
      block.repeat.mode === "single" ? [null] : (context.snapshots[block.key] ?? []);
    for (const q of block.questions) {
      // Conditions see only the questions above: their answers are already in.
      const visible = computeVisibility(template, {
        outlet: context.outlet,
        snapshots: context.snapshots,
        answers,
      });
      for (const sku of skus) {
        if (visible[visibilityKey(q.key, sku?.id ?? null)] !== true) continue;
        const value = answerValue(
          q,
          scene,
          sku ? products.get(sku.id) : undefined,
          photo,
          commented,
        );
        if (value === undefined) continue;
        answers.push(sku ? { key: q.key, product: sku.id, value } : { key: q.key, value });
      }
    }
  }
  return answers;
}

function answerValue(
  q: Question,
  scene: VisitScene,
  product: SyncProduct | undefined,
  photo: (question: Question & { type: "photo" }) => string[],
  commented: boolean,
): unknown {
  switch (q.type) {
    case "boolean":
      return booleanAnswer(q, scene, product);
    case "number":
      return numberAnswer(q, scene);
    case "money":
      return moneyAnswer(q, scene, product);
    case "text":
      if (q.required !== true && !commented) return undefined;
      return pick(scene.rnd, COMMENTS).slice(0, q.max_length ?? 500);
    case "select":
      return selectAnswer(q, scene);
    case "multiselect":
      return multiselectAnswer(q, scene);
    case "photo":
      return photo(q);
    case "date":
      if (q.required !== true && scene.rnd() < 0.3) return undefined;
      return dateAnswer(q, scene);
    case "daterange":
      return daterangeAnswer(q, scene);
  }
}

/** The condition context `outlet` as the phone builds it (ADR-0026 п. 1). */
function outletAttributes(outlet: SyncOutlet): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const name of ["city", "region", "chain", "channel"] as const) {
    const value = outlet[name];
    if (value) attrs[name] = value;
  }
  return { ...attrs, ...outlet.attributes };
}

function productAttributes(p: SyncProduct): Record<string, string> {
  return {
    ...(p.brand ? { brand: p.brand } : {}),
    ...(p.category ? { category: p.category } : {}),
    ...p.attributes,
  };
}

const only = (attrs: Record<string, string>, names: readonly string[]) =>
  Object.fromEntries(Object.entries(attrs).filter(([k]) => names.includes(k)));

/** SKU of each per_product block at this outlet: its list, the outlet assortment, the filter. */
function snapshotsOf(
  template: Template,
  outlet: SyncOutlet,
  phone: PhoneData,
): Record<string, Product[]> {
  const snapshots: Record<string, Product[]> = {};
  const attrs = outletAttributes(outlet);
  for (const block of template.blocks) {
    if (block.repeat.mode !== "per_product") continue;
    const repeat = block.repeat;
    const list = phone.lists.get(repeat.product_list);
    const ids = !list
      ? []
      : list.kind === "matrix"
        ? (phone.assortment.get(`${list.id}|${outlet.id}`) ?? [])
        : list.product_ids;
    const products = ids
      .map((id) => phone.products.get(id))
      .filter((p): p is SyncProduct => p !== undefined)
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
      .map((p) => ({ id: p.id, attrs: productAttributes(p) }));
    snapshots[block.key] = productSnapshot(repeat, attrs, products);
  }
  return snapshots;
}

// --- The run ------------------------------------------------------------------------------------

/**
 * Two weeks (or `options.days`) of past visits of the demo field workers, through the API on the
 * moved clock; the clock ends on `realNow` with the plan window expanded from it again.
 */
export async function seedDemoVisits(
  deps: DemoVisitDeps,
  options: DemoVisitOptions,
  realNow: Date,
): Promise<DemoVisitSummary> {
  const run = new Run(deps, options);
  const { timezone } = await run.project();
  const today = localDate(realNow, timezone);
  const first = addDays(options.lastDay ?? addDays(today, -1), 1 - options.days);
  const days = Array.from({ length: options.days }, (_, i) => addDays(first, i));
  run.summary.days = days;

  deps.clock.set(zonedTime(first, 6 * 60, timezone));
  const workers = await run.workers();
  run.summary.workers = workers.map((w) => w.email);
  deps.log(`${workers.length} field workers, ${days[0]} … ${days.at(-1)}`);
  await run.movePlanBack(workers, first, today);

  for (const date of days) {
    deps.clock.set(zonedTime(date, 6 * 60, timezone));
    await deps.expandPlans();
    for (const worker of workers) {
      await workDay(run, deps, options, { worker, date, today, timezone });
    }
    deps.log(
      `${date}: ${run.summary.completed} completed, ${run.summary.cancelled} cancelled, ${run.summary.missed} missed so far`,
    );
  }

  // Photos go up after the visits, by the real clock: the upload links are valid for 15 minutes.
  deps.clock.set(realNow);
  await deps.expandPlans();
  run.summary.photosTaken = run.pending.length;
  if (deps.upload) await run.uploadPhotos(deps.upload);
  return run.summary;
}

async function workDay(
  run: Run,
  deps: DemoVisitDeps,
  options: DemoVisitOptions,
  day: { worker: { id: string; email: string }; date: string; today: string; timezone: string },
): Promise<void> {
  const { worker, date, today, timezone: tz } = day;
  if (weekday(date) > 5) return;
  deps.clock.set(zonedTime(date, 7 * 60 + 30, tz));
  const phone = await run.pull(worker.email);
  const already = await run.visited(worker, date);
  const rnd = random(`${options.seed}|${worker.email}|${date}`);
  const planned = phone.plans
    .filter((p) => p.date === date && p.user_id === worker.id)
    .sort(
      (a, b) => (a.position ?? 0) - (b.position ?? 0) || a.outlet_id.localeCompare(b.outlet_id),
    );
  // Now and then a visit outside the plan: an outlet of the worker not planned today. The pull
  // returns outlets in the order of their changes, so the choice goes by id to repeat on a rerun.
  const own = [...phone.outlets.values()]
    .filter((o) => o.own && !planned.some((p) => p.outlet_id === o.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  const extra = own.length > 0 && rnd() < 0.3 ? pick(rnd, own) : undefined;
  const stops: { outletId: string; templateKey: string | null; planned: boolean }[] = [
    ...planned.map((p) => ({ outletId: p.outlet_id, templateKey: p.template_key, planned: true })),
    ...(extra ? [{ outletId: extra.id, templateKey: null, planned: false }] : []),
  ];

  let at = zonedTime(date, 8 * 60 + int(rnd, 0, 40), tz);
  let position: Point | undefined;
  for (const stop of stops) {
    const outlet = phone.outlets.get(stop.outletId);
    if (!outlet) continue;
    const visitId = stableUuid(`${options.seed}|visit|${worker.email}|${date}|${outlet.id}`);
    const made = already.get(outlet.id) ?? new Set<string>();
    if ([...made].some((id) => id !== visitId)) {
      run.summary.existing++;
      continue;
    }
    const known = made.has(visitId);
    const visit = random(`${options.seed}|${worker.email}|${date}|${outlet.id}`);
    const fate = visit();
    if (stop.planned && fate < 0.07) {
      run.summary.missed++;
      continue;
    }
    position = arrive(outlet, position, visit);
    const scene: VisitScene = {
      date,
      // The last week of the home page (ADR-0073): today − 6 … today.
      lastWeek: date >= addDays(today, -6),
      outlet,
      rnd: visit,
    };
    const template = chooseTemplate(phone, outlet, stop.templateKey, visit);
    if (!template) {
      run.summary.failures.push(`${date} ${outlet.external_code}: no template applies`);
      continue;
    }
    const start = at;
    if (stop.planned && fate < 0.11 && phone.cancelReasons.length > 0) {
      const cancelledAt = minutesLater(start, int(visit, 1, 4));
      deps.clock.set(minutesLater(cancelledAt, 1));
      const sent = await run.send(
        worker.email,
        visitId,
        {
          outlet_id: outlet.id,
          config_version: phone.configVersion,
          template_key: template.key,
          revision: 1,
          status: "cancelled",
          started_at: start.toISOString(),
          start: position,
          cancel_reason: pick(visit, phone.cancelReasons),
          cancelled_at: cancelledAt.toISOString(),
          answers: [],
          photos: [],
        },
        `${date} ${worker.email} ${outlet.external_code} (cancelled)`,
        known,
      );
      if (sent) run.summary.cancelled++;
      at = minutesLater(cancelledAt, int(visit, 8, 20));
      continue;
    }
    const minutes = visitMinutes(template, visit);
    const finish = minutesLater(start, minutes);
    const used = conditionAttributes(template);
    const snapshots = snapshotsOf(template, outlet, phone);
    const outletAttrs = outletAttributes(outlet);
    const photos: Record<string, unknown>[] = [];
    let n = 0;
    const photo = (q: Question & { type: "photo" }) => {
      const lo = q.min_count ?? 1;
      const count = int(visit, lo, Math.min(q.max_count ?? lo + 1, lo + 1));
      return Array.from({ length: count }, () => {
        const id = stableUuid(`${visitId}|photo|${n++}`);
        const gallery = q.allow_gallery === true && visit() < 0.25;
        photos.push({
          id,
          question_key: q.key,
          taken_at: (gallery
            ? minutesLater(start, -int(visit, 60, 3000))
            : minutesLater(start, q.key.includes("after") ? minutes - 2 : 2)
          ).toISOString(),
          location: gallery ? null : position,
          source: gallery ? "gallery" : "camera",
        });
        return id;
      });
    };
    const answers = answersOf(
      template,
      scene,
      { outlet: outletAttrs, snapshots },
      phone.products,
      photo,
    );
    const errors = validateAnswers(template, answers, { outlet: outletAttrs, snapshots, date });
    if (errors.length > 0) {
      run.summary.failures.push(
        `${date} ${outlet.external_code}: answers do not validate ${JSON.stringify(errors.slice(0, 3))}`,
      );
      continue;
    }
    deps.clock.set(minutesLater(finish, int(visit, 1, 6)));
    const sent = await run.send(
      worker.email,
      visitId,
      {
        outlet_id: outlet.id,
        config_version: phone.configVersion,
        template_key: template.key,
        revision: 1,
        status: "completed",
        started_at: start.toISOString(),
        finished_at: finish.toISOString(),
        start: position,
        finish: position,
        duration_seconds: minutes * 60,
        answers,
        photos,
        context: {
          outlet: only(outletAttrs, used.outlet),
          snapshots: Object.entries(snapshots).map(([block, products]) => ({
            block,
            products: products.map((p) => ({
              id: p.id,
              attrs: only(p.attrs as Record<string, string>, used.products[block] ?? []),
            })),
          })),
        },
      },
      `${date} ${worker.email} ${outlet.external_code}`,
      known,
    );
    if (sent) {
      if (stop.planned) run.summary.completed++;
      else run.summary.unplanned++;
      for (const p of photos) {
        run.pending.push({
          id: p.id as string,
          questionKey: p.question_key as string,
          worker: worker.email,
          known,
        });
      }
    }
    at = minutesLater(finish, int(visit, 8, 25));
  }
}

/** The planned template, or one that applies at the outlet: mostly the first, sometimes another. */
function chooseTemplate(
  phone: PhoneData,
  outlet: SyncOutlet,
  key: string | null,
  rnd: () => number,
): Template | undefined {
  if (key !== null) return phone.templates.find((t) => t.key === key);
  const applies = phone.templates.filter((t) => templateApplies(t, outletAttributes(outlet)));
  if (applies.length <= 1) return applies[0];
  return rnd() < 0.8 ? applies[0] : pick(rnd, applies.slice(1));
}

/** Minutes of a visit: within the template's duration, now and then shorter (the «short» flag). */
function visitMinutes(template: Template, rnd: () => number): number {
  const min = template.duration?.min_minutes ?? 5;
  const max = template.duration?.max_minutes ?? 60;
  if (min > 1 && rnd() < 0.04) return int(rnd, 1, min - 1);
  return int(rnd, min + 2, Math.max(min + 2, Math.min(max, min + 35)));
}

/**
 * Where the phone is at the start: near the outlet (5–40 m), now and then out of the geofence
 * (150–400 m); an outlet without coordinates — near the previous stop.
 */
function arrive(outlet: SyncOutlet, last: Point | undefined, rnd: () => number): Point | undefined {
  const centre =
    outlet.latitude !== null && outlet.longitude !== null
      ? { latitude: outlet.latitude, longitude: outlet.longitude }
      : last;
  if (!centre) return undefined;
  const metres = rnd() < 0.05 ? between(rnd, 150, 400) : between(rnd, 5, 40);
  const angle = between(rnd, 0, 2 * Math.PI);
  const dLat = (metres * Math.cos(angle)) / 111_320;
  const dLon = (metres * Math.sin(angle)) / (111_320 * Math.cos((centre.latitude * Math.PI) / 180));
  return {
    latitude: Number((centre.latitude + dLat).toFixed(6)),
    longitude: Number((centre.longitude + dLon).toFixed(6)),
    accuracy_m: Math.round(between(rnd, 4, 25)),
  };
}
