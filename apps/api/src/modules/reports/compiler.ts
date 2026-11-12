// `reports/compiler` (RFC-5 «Генерация SQL, права и лимиты», ADR-0065): a `ReportDefinition` and
// the project's field catalog → one parameterised query over the marts of schema `rpt`. Each metric
// has its source (п. 2); the sources of a view are grouped by its dimensions and merged by
// `UNION ALL`. Names of tables and columns come only from the schema objects of @sfa/db and the
// constants here; every value of a definition — keys, filter values, dates, the scope — is a
// parameter. Runs under the sfa_app pool with the project context (RLS is the second layer).
import {
  ANSWERS_MAX_DAYS,
  ANSWERS_PAGE_SIZE,
  type AnswersReport,
  type DimensionRef,
  type ReportAgg,
  type ReportDefinition,
  type ReportDimension,
  type ReportFilter,
  type ReportFilterCompare,
  type ReportMetric,
  type ReportRange,
  type ReportSystemField,
  reportFieldLabel,
} from "@sfa/config";
import {
  alias,
  dimOutlet,
  dimProduct,
  dimUser,
  factAnswer,
  factOrder,
  factOrderLine,
  factPhoto,
  factPlan,
  factTask,
  factVisit,
  type SQL,
  sql,
} from "@sfa/db";
import { currentLocale, messages } from "../../i18n/index.ts";
import type { CatalogField, FieldType, ProjectCatalog } from "./catalog.ts";
import { isCalendarDate, type Period, type Relative, relativePeriod } from "./dates.ts";

/** A definition the catalog refuses: the path in the definition and a readable reason (400). */
export class CompileError extends Error {
  readonly path: string;

  constructor(path: string, message: string) {
    super(message);
    this.path = path;
  }
}

export interface CompileContext {
  catalog: ProjectCatalog;
  /** Today in the project's time zone (relative periods, overdue tasks). */
  today: string;
  /** Time of the request: «today» of each outlet decides missed planned visits. */
  now: Date;
  /** The project's time zone: for an outlet the marts do not know yet. */
  timezone: string;
  /** A supervisor's subtree (ADR-0065 п. 7); `undefined` — the whole project. */
  team: readonly string[] | undefined;
  /** Correlated subquery: the last pull of the user in `userId` (`sync`, ADR-0056 п. 6). */
  lastPullAt(userId: SQL): SQL;
  /**
   * Rows of an export to Excel (ADR-0076 п. 2): replaces the limit of the view and of the photo
   * feed; unset — the screen's limits.
   */
  rowLimit?: number | undefined;
  /** «Answers»: the page after this row (ADR-0087 п. 5); unset — the first page. */
  after?: AnswersKey | undefined;
}

/** Key of a row of «Answers»: its place in the order of the report, and where a page goes on. */
export interface AnswersKey {
  date: string;
  visitId: string;
  question: string;
  /** The SKU id; empty — a question outside a per-SKU block. */
  product: string;
}

export type Grain = NonNullable<DimensionRef["grain"]>;

/** `answer` — the value of «Answers», text read by the type of its row (ADR-0087 п. 4). */
export type ColumnType = FieldType | "number" | "money" | "answer";

export interface ReportColumn {
  field: string;
  kind: "dimension" | "metric";
  label: string;
  type: ColumnType;
  /** A date dimension. */
  grain?: Grain | undefined;
  /** A metric of a question. */
  agg?: ReportAgg | undefined;
  /** A money metric (Г11). */
  currency?: string | undefined;
  /** Labels of the values of a `select` / `multiselect` dimension by key. */
  options?: Record<string, string> | undefined;
  /** Data of the row the screen and Excel do not show as a column (ADR-0087 п. 4). */
  hidden?: boolean | undefined;
}

export interface CompiledReport {
  /** Columns `c0…` in the order of `columns`, and `l<i>` — the name of an id of column `i`. */
  query: SQL;
  columns: ReportColumn[];
  /** Indices of columns whose values are ids with a name in `l<i>`. */
  labelled: number[];
  /** Reads `fact_answer` (ADR-0065 п. 8). */
  heavy: boolean;
  /** Sources the query reads, for the journal. */
  sources: string[];
  /** Rows asked for; the query returns one more if there are more. */
  limit: number | undefined;
  /**
   * «Answers»: columns of the row key (date, visit, question, SKU), the cursor of the next page is
   * made of the last row (ADR-0087 п. 5); unset — the view has no pages.
   */
  keyColumns?: readonly [number, number, number, number] | undefined;
}

/** Rows of a table, pivot or chart when the definition sets no `limit`. */
export const DEFAULT_LIMIT = 1000;
/** Photos of the feed per request; pages are the photo report API (task 5.6). */
export const PHOTOS_LIMIT = 60;

type SourceKind = "visit" | "answer" | "photo" | "plan" | "task" | "user" | "order" | "order_line";

const V = alias(factVisit, "v");
/** An alias of `fact_answer`: the answer source and joined answers of the same visit. */
const answerAlias = (name: string) => alias(factAnswer, name);
type AnswerAlias = ReturnType<typeof answerAlias>;
const A: AnswerAlias = answerAlias("a");
const P = alias(factPhoto, "p");
const PL = alias(factPlan, "pl");
const T = alias(factTask, "t");
const U = alias(dimUser, "u");
/** Orders and their lines (task O.16, ADR-0140 п. 5). */
const SO = alias(factOrder, "so");
const SL = alias(factOrderLine, "sl");
const O = alias(dimOutlet, "o");
const D = alias(dimProduct, "d");

const BASE: Record<SourceKind, { table: SQL; name: string }> = {
  visit: { table: sql`${factVisit}`, name: "v" },
  answer: { table: sql`${factAnswer}`, name: "a" },
  photo: { table: sql`${factPhoto}`, name: "p" },
  plan: { table: sql`${factPlan}`, name: "pl" },
  task: { table: sql`${factTask}`, name: "t" },
  user: { table: sql`${dimUser}`, name: "u" },
  order: { table: sql`${factOrder}`, name: "so" },
  order_line: { table: sql`${factOrderLine}`, name: "sl" },
};

const MOBILE_ROLES = ["field_worker", "supervisor"] as const;

/** Which source a system metric belongs to (ADR-0065 п. 2). */
const SYSTEM_METRIC_SOURCE: Record<string, SourceKind> = {
  "sys.visits": "visit",
  "sys.cancelled_visits": "visit",
  "sys.corrected_visits": "visit",
  "sys.avg_duration": "visit",
  "sys.out_of_geofence_share": "visit",
  "sys.first_visit_at": "visit",
  "sys.last_visit_at": "visit",
  "sys.planned_visits": "plan",
  "sys.plan_done_visits": "plan",
  "sys.plan_missed_visits": "plan",
  "sys.plan_completion": "plan",
  "sys.photos": "photo",
  "sys.tasks": "task",
  "sys.tasks_done": "task",
  "sys.tasks_overdue": "task",
  "sys.tasks_cancelled": "task",
  "sys.task_completion": "task",
  "sys.last_sync_at": "user",
  "sys.orders": "order",
  "sys.order_sum": "order",
  "sys.order_lines": "order",
  "sys.order_quantity": "order_line",
  "sys.order_line_sum": "order_line",
};

interface MetricSpec {
  index: number;
  field: CatalogField;
  agg: ReportAgg | undefined;
  baseline: CatalogField | undefined;
  type: ColumnType;
}

interface DimSpec {
  index: number;
  field: CatalogField;
  grain: Grain | undefined;
  path: string;
}

interface SourceSpec {
  key: string;
  kind: SourceKind;
  /** The question of an answer source. */
  question?: CatalogField | undefined;
  /** An answer source counting the share of options (ADR-0065 п. 4). */
  share?: boolean;
  metrics: MetricSpec[];
}

/** Value types of the SQL columns: dimensions cast to them, so that UNION branches agree. */
function dimCast(type: FieldType): SQL {
  switch (type) {
    case "date":
      return sql`date`;
    case "user":
    case "outlet":
    case "product":
      return sql`uuid`;
    case "boolean":
      return sql`boolean`;
    case "order":
      return sql`integer`;
    default:
      return sql`text`;
  }
}

const metricCast = (type: ColumnType) => (type === "datetime" ? sql`timestamptz` : sql`float8`);

const isCounter = (m: MetricSpec) => m.type === "integer";

function list(values: readonly SQL[]): SQL {
  return sql.join([...values], sql`, `);
}

const ident = (name: string): SQL => sql`${sql.identifier(name)}`;

// ---------------------------------------------------------------------------------------------
// One source: its FROM, joins, columns and conditions.

class Source {
  private readonly joins = new Set<"v" | "o" | "d" | "u">();
  private readonly extra: SQL[] = [];
  heavy: boolean;
  readonly spec: SourceSpec;
  private readonly ctx: CompileContext;
  private readonly counter: { next: number };

  constructor(spec: SourceSpec, ctx: CompileContext, counter: { next: number }) {
    this.spec = spec;
    this.ctx = ctx;
    this.counter = counter;
    this.heavy = spec.kind === "answer";
  }

  private get kind() {
    return this.spec.kind;
  }

  private unresolvable(field: string, path: string): never {
    throw new CompileError(path, `${field} cannot be combined with ${describe(this.spec)}`);
  }

  date(path: string): SQL {
    switch (this.kind) {
      case "visit":
        return sql`${V.visitDate}`;
      case "answer":
        return sql`${A.visitDate}`;
      case "photo":
        return sql`${P.visitDate}`;
      case "plan":
        return sql`${PL.planDate}`;
      case "task":
        return sql`${T.createdDate}`;
      case "order":
        return sql`${SO.orderDate}`;
      case "order_line":
        return sql`${SL.orderDate}`;
      case "user":
        return this.unresolvable("sys.date", path);
    }
  }

  user(): SQL {
    switch (this.kind) {
      case "visit":
        return sql`${V.userId}`;
      case "answer":
        return sql`${A.userId}`;
      case "photo":
        return sql`${P.userId}`;
      case "plan":
        return sql`${PL.userId}`;
      case "task":
        return sql`${T.assigneeId}`;
      case "user":
        return sql`${U.userId}`;
      case "order":
        return sql`${SO.userId}`;
      case "order_line":
        return sql`${SL.userId}`;
    }
  }

  private projectId(): SQL {
    switch (this.kind) {
      case "visit":
        return sql`${V.projectId}`;
      case "answer":
        return sql`${A.projectId}`;
      case "photo":
        return sql`${P.projectId}`;
      case "plan":
        return sql`${PL.projectId}`;
      case "task":
        return sql`${T.projectId}`;
      case "user":
        return sql`${U.projectId}`;
      case "order":
        return sql`${SO.projectId}`;
      case "order_line":
        return sql`${SL.projectId}`;
    }
  }

  outlet(path: string): SQL {
    switch (this.kind) {
      case "visit":
        return sql`${V.outletId}`;
      case "answer":
        return sql`${A.outletId}`;
      case "photo":
        return sql`${P.outletId}`;
      case "plan":
        return sql`${PL.outletId}`;
      case "task":
        return sql`${T.outletId}`;
      case "order":
        return sql`${SO.outletId}`;
      case "order_line":
        return sql`${SL.outletId}`;
      case "user":
        return this.unresolvable("sys.outlet", path);
    }
  }

  product(field: string, path: string): SQL {
    if (this.kind === "answer") return sql`${A.productId}`;
    if (this.kind === "photo") return sql`${P.productId}`;
    if (this.kind === "order_line") return sql`${SL.productId}`;
    return this.unresolvable(field, path);
  }

  /** The visit of the row (`fact_visit`): itself, or joined by `visit_id`. */
  private visitRow(field: string, path: string): typeof V {
    if (this.kind === "visit") return V;
    if (this.kind === "answer" || this.kind === "photo") {
      this.joins.add("v");
      return V;
    }
    return this.unresolvable(field, path);
  }

  private visitKey(field: string, path: string): { id: SQL; date: SQL; product: SQL | undefined } {
    switch (this.kind) {
      case "visit":
        return { id: sql`${V.visitId}`, date: sql`${V.visitDate}`, product: undefined };
      case "answer":
        return { id: sql`${A.visitId}`, date: sql`${A.visitDate}`, product: sql`${A.productId}` };
      case "photo":
        return { id: sql`${P.visitId}`, date: sql`${P.visitDate}`, product: sql`${P.productId}` };
      default:
        return this.unresolvable(field, path);
    }
  }

  private outletRow(): typeof O {
    this.joins.add("o");
    return O;
  }

  private productRow(field: string, path: string): typeof D {
    this.product(field, path);
    this.joins.add("d");
    return D;
  }

  /** The current membership of the row's user (`dim_user`): itself, or joined. */
  private memberRow(): typeof U {
    if (this.kind !== "user") this.joins.add("u");
    return U;
  }

  /** The answer of question `q` the row refers to, as an alias of `fact_answer`. */
  private ownQuestion(q: CatalogField): boolean {
    return this.kind === "answer" && this.spec.question?.id === q.id;
  }

  /** `fact_answer` of the same visit (and SKU, ADR-0065 п. 4) for question `q`, under `name`. */
  private sameVisitAnswer(q: CatalogField, name: string, path: string) {
    const key = this.visitKey(q.id, path);
    const f = answerAlias(name);
    this.heavy = true;
    const conditions = [
      sql`${f.visitId} = ${key.id}`,
      sql`${f.visitDate} = ${key.date}`,
      sql`${f.questionKey} = ${questionKey(q)}`,
    ];
    if (q.perProduct && key.product !== undefined) {
      conditions.push(sql`(${key.product} IS NULL OR ${f.productId} = ${key.product})`);
    }
    return { f, on: sql.join(conditions, sql` AND `) };
  }

  /** The SQL value of a dimension (ADR-0065 п. 2), cast to its type. */
  dimension(dim: DimSpec): SQL {
    return sql`(${this.dimensionValue(dim)})::${dimCast(dim.field.type)}`;
  }

  private dimensionValue({ field, grain, path }: DimSpec): SQL {
    const id = field.id;
    if (id === "sys.date") {
      const date = this.date(path);
      if (grain === "week") return sql`date_trunc('week', ${date})`;
      if (grain === "month") return sql`date_trunc('month', ${date})`;
      return date;
    }
    if (id === "sys.user") return this.user();
    if (id === "sys.supervisor") {
      if (this.kind === "visit" || this.kind === "answer" || this.kind === "photo") {
        return sql`${this.visitRow(id, path).supervisorId}`;
      }
      // An order keeps the supervisor of its staff member, as a visit does (Г6).
      if (this.kind === "order") return sql`${SO.supervisorId}`;
      if (this.kind === "order_line") return sql`${SL.supervisorId}`;
      return sql`${this.memberRow().supervisorId}`;
    }
    if (id === "sys.order") {
      if (this.kind === "order") return sql`${SO.number}`;
      if (this.kind === "order_line") return sql`${SL.number}`;
      return this.unresolvable(id, path);
    }
    if (id === "sys.outlet") return this.outlet(path);
    if (id === "sys.product") return this.product(id, path);
    if (id === "sys.planned") return sql`${this.visitRow(id, path).planned}`;
    if (id === "sys.visit_status") return sql`${this.visitRow(id, path).status}`;
    if (id === "sys.cancel_reason") return sql`${this.visitRow(id, path).cancelReasonKey}`;
    if (id === "sys.question") {
      if (this.kind === "answer") return sql`${A.questionKey}`;
      if (this.kind === "photo") return sql`${P.questionKey}`;
      return this.unresolvable(id, path);
    }
    if (id.startsWith("attr.outlet.")) {
      this.outlet(path);
      return attributeValue(this.outletRow(), id.slice("attr.outlet.".length), OUTLET_COLUMNS);
    }
    if (id.startsWith("attr.product.")) {
      const row = this.productRow(id, path);
      return attributeValue(row, id.slice("attr.product.".length), PRODUCT_COLUMNS);
    }
    if (id.startsWith("q.")) return this.questionDimension(field, path);
    throw new CompileError(path, `${id} is not a dimension`);
  }

  private questionDimension(q: CatalogField, path: string): SQL {
    if (this.ownQuestion(q)) return questionValue(A, q);
    // A row without its own SKU would join one answer per SKU and count itself that many times.
    if (q.perProduct && !(this.kind === "answer" && this.spec.question?.perProduct === true)) {
      this.unresolvable(q.id, path);
    }
    const name = `q${this.counter.next++}`;
    const { f, on } = this.sameVisitAnswer(q, name, path);
    this.extra.push(sql`JOIN ${factAnswer} AS ${ident(name)} ON ${on}`);
    return questionValue(f, q);
  }

  // -------------------------------------------------------------------------------------------
  // Filters (ADR-0065 п. 4, 5).

  condition(filter: ReportFilter, path: string): SQL {
    if ("all" in filter) {
      return sql`(${sql.join(
        filter.all.map((f, i) => this.condition(f, `${path}.all.${i}`)),
        sql` AND `,
      )})`;
    }
    if ("any" in filter) {
      return sql`(${sql.join(
        filter.any.map((f, i) => this.condition(f, `${path}.any.${i}`)),
        sql` OR `,
      )})`;
    }
    if ("not" in filter) return sql`NOT (${this.condition(filter.not, `${path}.not`)})`;
    return this.compare(filter, path);
  }

  private compare(c: ReportFilterCompare, path: string): SQL {
    const field = this.ctx.catalog.fields.get(c.field);
    if (field === undefined) throw new CompileError(`${path}.field`, `Unknown field ${c.field}`);
    if (!field.dimension && !field.id.startsWith("q.")) {
      throw new CompileError(`${path}.field`, `${c.field} is a metric: it cannot be filtered`);
    }
    const id = field.id;
    if (id === "sys.date") {
      // The staff list is not limited by the period of the facts (ADR-0065 п. 5).
      if (this.kind === "user") {
        dateCondition(sql`NULL::date`, c, path, this.ctx.today);
        return sql`TRUE`;
      }
      return dateCondition(this.date(path), c, path, this.ctx.today);
    }
    if (id.startsWith("q.")) return this.questionCondition(field, c, path);
    const value = this.dimensionValue({ index: -1, field, grain: undefined, path });
    switch (field.type) {
      case "user":
      case "outlet":
      case "product":
        return textCondition(value, c, path, (v) => uuidValue(v, `${path}.value`), sql`uuid`);
      case "boolean":
        return booleanCondition(value, c, path);
      case "order":
        return numberCondition(value, c, path);
      case "visit_status":
        return textCondition(
          sql`(${value})::text`,
          c,
          path,
          (v) => {
            if (v !== "completed" && v !== "cancelled") {
              throw new CompileError(`${path}.value`, "Visit status is completed or cancelled");
            }
            return v;
          },
          sql`text`,
        );
      default:
        return textCondition(value, c, path, (v) => String(v), sql`text`);
    }
  }

  private questionCondition(q: CatalogField, c: ReportFilterCompare, path: string): SQL {
    if (q.type === "text" || q.type === "photo") {
      throw new CompileError(`${path}.field`, `A ${q.type} question cannot be filtered`);
    }
    if (this.ownQuestion(q)) return answerCondition(A, q, c, path, this.ctx.today);
    const name = `f${this.counter.next++}`;
    const { f, on } = this.sameVisitAnswer(q, name, path);
    const inner = answerCondition(f, q, c, path, this.ctx.today);
    return sql`EXISTS (SELECT 1 FROM ${factAnswer} AS ${ident(name)} WHERE ${on} AND ${inner})`;
  }

  // -------------------------------------------------------------------------------------------
  // Metrics (ADR-0065 п. 3, 4).

  metric(m: MetricSpec): SQL {
    const id = m.field.id;
    if (id.startsWith("q.")) return this.questionMetric(m);
    const completed = sql`${V.status} = 'completed'`;
    switch (id) {
      case "sys.visits":
        return sql`count(*) FILTER (WHERE ${completed})`;
      case "sys.cancelled_visits":
        return sql`count(*) FILTER (WHERE ${V.status} = 'cancelled')`;
      case "sys.corrected_visits":
        return sql`count(*) FILTER (WHERE ${V.corrected})`;
      case "sys.avg_duration":
        return sql`avg(${V.durationSeconds}) FILTER (WHERE ${completed})`;
      case "sys.out_of_geofence_share":
        return share(
          sql`count(*) FILTER (WHERE ${completed} AND ${V.outsideGeofence})`,
          sql`count(*) FILTER (WHERE ${completed} AND ${V.outsideGeofence} IS NOT NULL)`,
        );
      case "sys.first_visit_at":
        return sql`min(${V.startedAt}) FILTER (WHERE ${completed})`;
      case "sys.last_visit_at":
        return sql`max(${V.startedAt}) FILTER (WHERE ${completed})`;
      case "sys.planned_visits":
        return sql`count(*)`;
      case "sys.plan_done_visits":
        return sql`count(*) FILTER (WHERE ${this.planDone()})`;
      case "sys.plan_missed_visits":
        return sql`count(*) FILTER (WHERE ${this.planMissed()})`;
      case "sys.plan_completion":
        return share(
          sql`count(*) FILTER (WHERE ${this.planDone()})`,
          sql`count(*) FILTER (WHERE ${this.planDone()} OR ${this.planMissed()})`,
        );
      case "sys.photos":
        return sql`count(*)`;
      case "sys.tasks":
        return sql`count(*)`;
      case "sys.tasks_done":
        return sql`count(*) FILTER (WHERE ${T.status} = 'done')`;
      case "sys.tasks_overdue":
        return sql`count(*) FILTER (WHERE ${T.status} = 'open' AND ${T.dueDate} < ${this.ctx.today}::date)`;
      case "sys.tasks_cancelled":
        return sql`count(*) FILTER (WHERE ${T.status} = 'cancelled')`;
      case "sys.task_completion":
        return share(
          sql`count(*) FILTER (WHERE ${T.status} = 'done')`,
          sql`count(*) FILTER (WHERE ${T.status} <> 'cancelled')`,
        );
      case "sys.last_sync_at":
        return sql`max(${this.ctx.lastPullAt(sql`${U.userId}`)})`;
      case "sys.orders":
        return sql`count(*)`;
      case "sys.order_sum":
        return sql`sum(${SO.totalSum})`;
      case "sys.order_lines":
        return sql`sum(${SO.lineCount})`;
      case "sys.order_quantity":
        return sql`sum(${SL.quantity})`;
      case "sys.order_line_sum":
        return sql`sum(${SL.lineSum})`;
      default:
        throw new Error(`no expression for ${id}`);
    }
  }

  private planDone(): SQL {
    return sql`(${PL.visitId} IS NOT NULL AND ${PL.visitStatus} <> 'cancelled')`;
  }

  /** Not done and its date is before today of the outlet (ADR-0062 п. 5). */
  private planMissed(): SQL {
    const o = this.outletRow();
    const zone = sql`coalesce(${o.timezone}, ${this.ctx.timezone})`;
    return sql`(NOT ${this.planDone()} AND ${PL.planDate} < (${this.ctx.now.toISOString()}::timestamptz AT TIME ZONE ${zone})::date)`;
  }

  private questionMetric(m: MetricSpec): SQL {
    const q = m.field;
    if (q.type === "photo") {
      const key = questionKey(q);
      if (m.agg === "count") return sql`count(*) FILTER (WHERE ${P.questionKey} = ${key})`;
      // share_visits: completed visits with a photo of the question (ADR-0065 п. 4).
      const photo = alias(factPhoto, "pq");
      const withPhoto = sql`EXISTS (SELECT 1 FROM ${factPhoto} AS ${ident("pq")} WHERE ${photo.visitId} = ${V.visitId} AND ${photo.visitDate} = ${V.visitDate} AND ${photo.questionKey} = ${key})`;
      return share(
        sql`count(*) FILTER (WHERE ${V.status} = 'completed' AND ${withPhoto})`,
        sql`count(*) FILTER (WHERE ${V.status} = 'completed')`,
      );
    }
    switch (m.agg) {
      case "count":
        return q.type === "multiselect" ? sql`count(DISTINCT ${answerKey()})` : sql`count(*)`;
      case "share_true":
        return share(sql`count(*) FILTER (WHERE ${A.valBool})`, sql`count(${A.valBool})`);
      case "share_false":
        return share(sql`count(*) FILTER (WHERE NOT ${A.valBool})`, sql`count(${A.valBool})`);
      case "sum":
        return sql`sum(${A.valNum})`;
      case "avg":
        return sql`avg(${A.valNum})`;
      case "min":
        return sql`min(${A.valNum})`;
      case "max":
        return sql`max(${A.valNum})`;
      case "median":
        return sql`percentile_cont(0.5) WITHIN GROUP (ORDER BY ${A.valNum})`;
      case "deviation_pct": {
        const baseline = m.baseline as CatalogField;
        const row = this.productRow(baseline.id, "metrics");
        const text = attributeValue(
          row,
          baseline.id.slice("attr.product.".length),
          PRODUCT_COLUMNS,
        );
        const value = numericText(text);
        return sql`avg((${A.valNum} / nullif(${value}, 0) - 1) * 100)`;
      }
      default:
        throw new Error(`no expression for ${q.id} ${m.agg}`);
    }
  }

  // -------------------------------------------------------------------------------------------

  /** The scope (ADR-0065 п. 7), the source's own conditions and the filter of the view. */
  where(filter: ReportFilter | undefined): SQL {
    const parts: SQL[] = [];
    // Without a question — the answers of every question («Answers», ADR-0087 п. 3).
    if (this.kind === "answer" && this.spec.question !== undefined) {
      parts.push(sql`${A.questionKey} = ${questionKey(this.spec.question)}`);
    }
    if (this.kind === "user") {
      parts.push(
        sql`${U.isMember} AND ${U.deactivatedAt} IS NULL AND ${U.role} IN (${list(
          MOBILE_ROLES.map((r) => sql`${r}`),
        )})`,
      );
    }
    const team = this.ctx.team;
    if (team !== undefined) {
      parts.push(
        team.length === 0
          ? sql`FALSE`
          : sql`${this.user()} IN (${list(team.map((id) => sql`${id}::uuid`))})`,
      );
    }
    if (filter !== undefined) parts.push(this.condition(filter, "filters"));
    return parts.length === 0 ? sql`TRUE` : sql.join(parts, sql` AND `);
  }

  /** FROM with the joins the columns and conditions asked for; call after them. */
  from(): SQL {
    const base = BASE[this.kind];
    const parts: SQL[] = [sql`${base.table} AS ${ident(base.name)}`];
    if (this.joins.has("v")) {
      const id = this.kind === "answer" ? A.visitId : P.visitId;
      parts.push(sql`LEFT JOIN ${factVisit} AS ${ident("v")} ON ${V.visitId} = ${id}`);
    }
    if (this.joins.has("o")) {
      parts.push(
        sql`LEFT JOIN ${dimOutlet} AS ${ident("o")} ON ${O.outletId} = ${this.outlet("")}`,
      );
    }
    if (this.joins.has("d")) {
      parts.push(
        sql`LEFT JOIN ${dimProduct} AS ${ident("d")} ON ${D.productId} = ${this.product("", "")}`,
      );
    }
    if (this.joins.has("u")) {
      parts.push(
        sql`LEFT JOIN ${dimUser} AS ${ident("u")} ON ${U.projectId} = ${this.projectId()} AND ${U.userId} = ${this.user()}`,
      );
    }
    parts.push(...this.extra);
    return sql.join(parts, sql` `);
  }
}

const OUTLET_COLUMNS = {
  city: O.city,
  region: O.region,
  chain: O.chain,
  channel: O.channel,
} as const;
const PRODUCT_COLUMNS = { brand: D.brand, category: D.category } as const;

function attributeValue<R extends typeof O | typeof D>(
  row: R,
  key: string,
  columns: Record<string, unknown>,
): SQL {
  const column = Object.hasOwn(columns, key) ? columns[key] : undefined;
  if (column !== undefined) return sql`${column}`;
  return sql`${row.attributes} ->> ${key}`;
}

/** A number written as text, `,` as the decimal separator too; anything else — NULL. */
function numericText(text: SQL): SQL {
  const normal = sql`replace(${text}, ',', '.')`;
  return sql`(CASE WHEN ${normal} ~ ${"^-?[0-9]+(\\.[0-9]+)?$"} THEN ${normal}::numeric END)`;
}

const questionKey = (q: CatalogField) => q.id.slice("q.".length);

/** One answer: the visit and SKU (a multiselect has a row per option). */
const answerKey = () => sql`${A.visitId}::text || coalesce(${A.productId}::text, '')`;

const share = (part: SQL, whole: SQL) => sql`100.0 * ${part} / nullif(${whole}, 0)`;

function questionValue(f: AnswerAlias, q: CatalogField): SQL {
  switch (q.type) {
    case "boolean":
      return sql`${f.valBool}`;
    case "select":
    case "multiselect":
      return sql`${f.valOption}`;
    case "date":
      return sql`${f.valDateFrom}`;
    case "daterange":
      return sql`${f.valDateFrom}::text || '/' || ${f.valDateTo}::text`;
    default:
      throw new CompileError("rows", `A ${q.type} question cannot be a dimension`);
  }
}

// ---------------------------------------------------------------------------------------------
// Values and operators.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uuidValue(v: unknown, path: string): string {
  if (typeof v !== "string" || !UUID.test(v)) throw new CompileError(path, "Expected a UUID");
  return v;
}

const isRelative = (v: unknown): v is { relative: Relative } =>
  typeof v === "object" && v !== null && "relative" in v;
const isRange = (v: unknown): v is ReportRange =>
  typeof v === "object" && v !== null && "from" in v && "to" in v;

function asArray(c: ReportFilterCompare, path: string): unknown[] {
  if (!Array.isArray(c.value)) throw new CompileError(`${path}.value`, `${c.op} takes a list`);
  return c.value;
}

function scalar(c: ReportFilterCompare, path: string): unknown {
  if (Array.isArray(c.value) || isRange(c.value)) {
    throw new CompileError(`${path}.value`, `${c.op} takes one value`);
  }
  return c.value;
}

/** A date or a relative value as a period of days. */
function datePeriod(v: unknown, path: string, today: string): Period {
  if (isRelative(v)) return relativePeriod(v.relative, today);
  if (typeof v === "string" && isCalendarDate(v)) return { from: v, to: v };
  throw new CompileError(path, "Expected a date YYYY-MM-DD or a relative period");
}

function dateCondition(col: SQL, c: ReportFilterCompare, path: string, today: string): SQL {
  const at = `${path}.value`;
  const day = (d: string) => sql`${d}::date`;
  switch (c.op) {
    case "between": {
      if (isRange(c.value)) {
        const from = datePeriod(c.value.from, `${at}.from`, today).from;
        const to = datePeriod(c.value.to, `${at}.to`, today).to;
        return sql`${col} BETWEEN ${day(from)} AND ${day(to)}`;
      }
      if (!isRelative(c.value)) throw new CompileError(at, "between takes {from, to} or a period");
      const p = relativePeriod(c.value.relative, today);
      return sql`${col} BETWEEN ${day(p.from)} AND ${day(p.to)}`;
    }
    case "eq":
    case "neq": {
      const p = datePeriod(scalar(c, path), at, today);
      const inside = sql`${col} BETWEEN ${day(p.from)} AND ${day(p.to)}`;
      return c.op === "eq" ? inside : sql`NOT (${inside})`;
    }
    case "gt":
      return sql`${col} > ${day(datePeriod(scalar(c, path), at, today).to)}`;
    case "gte":
      return sql`${col} >= ${day(datePeriod(scalar(c, path), at, today).from)}`;
    case "lt":
      return sql`${col} < ${day(datePeriod(scalar(c, path), at, today).from)}`;
    case "lte":
      return sql`${col} <= ${day(datePeriod(scalar(c, path), at, today).to)}`;
    case "in":
    case "nin": {
      const days = asArray(c, path).map((v, i) => {
        if (typeof v !== "string" || !isCalendarDate(v)) {
          throw new CompileError(`${at}.${i}`, "Expected a date YYYY-MM-DD");
        }
        return day(v);
      });
      const inside = sql`${col} IN (${list(days)})`;
      return c.op === "in" ? inside : sql`NOT coalesce(${inside}, FALSE)`;
    }
    case "active_on":
      throw new CompileError(`${path}.op`, "active_on is for a daterange question");
  }
}

function textCondition(
  col: SQL,
  c: ReportFilterCompare,
  path: string,
  value: (v: unknown) => string,
  cast: SQL,
): SQL {
  const param = (v: unknown) => sql`${value(v)}::${cast}`;
  switch (c.op) {
    case "eq":
      return sql`${col} = ${param(scalar(c, path))}`;
    case "neq":
      return sql`${col} IS DISTINCT FROM ${param(scalar(c, path))}`;
    case "in":
      return sql`${col} IN (${list(asArray(c, path).map(param))})`;
    case "nin":
      return sql`NOT coalesce(${col} IN (${list(asArray(c, path).map(param))}), FALSE)`;
    default:
      throw new CompileError(`${path}.op`, `${c.op} does not apply to ${c.field}`);
  }
}

function booleanCondition(col: SQL, c: ReportFilterCompare, path: string): SQL {
  if (c.op !== "eq" && c.op !== "neq") {
    throw new CompileError(`${path}.op`, `${c.op} does not apply to ${c.field}`);
  }
  const v = scalar(c, path);
  if (typeof v !== "boolean") throw new CompileError(`${path}.value`, "Expected true or false");
  return c.op === "eq" ? sql`${col} = ${v}` : sql`${col} IS DISTINCT FROM ${v}`;
}

const DECIMAL = /^-?\d+(\.\d+)?$/;

function numberValue(v: unknown, path: string): SQL {
  if (typeof v === "number" && Number.isFinite(v)) return sql`${String(v)}::numeric`;
  if (typeof v === "string" && DECIMAL.test(v)) return sql`${v}::numeric`;
  throw new CompileError(path, "Expected a number");
}

function numberCondition(col: SQL, c: ReportFilterCompare, path: string): SQL {
  const at = `${path}.value`;
  switch (c.op) {
    case "eq":
      return sql`${col} = ${numberValue(scalar(c, path), at)}`;
    case "neq":
      return sql`${col} IS DISTINCT FROM ${numberValue(scalar(c, path), at)}`;
    case "gt":
      return sql`${col} > ${numberValue(scalar(c, path), at)}`;
    case "gte":
      return sql`${col} >= ${numberValue(scalar(c, path), at)}`;
    case "lt":
      return sql`${col} < ${numberValue(scalar(c, path), at)}`;
    case "lte":
      return sql`${col} <= ${numberValue(scalar(c, path), at)}`;
    case "between": {
      if (!isRange(c.value)) throw new CompileError(at, "between takes {from, to}");
      const from = numberValue(c.value.from, `${at}.from`);
      const to = numberValue(c.value.to, `${at}.to`);
      return sql`${col} BETWEEN ${from} AND ${to}`;
    }
    case "in":
    case "nin": {
      const values = asArray(c, path).map((v, i) => numberValue(v, `${at}.${i}`));
      const inside = sql`${col} IN (${list(values)})`;
      return c.op === "in" ? inside : sql`NOT coalesce(${inside}, FALSE)`;
    }
    case "active_on":
      throw new CompileError(`${path}.op`, "active_on is for a daterange question");
  }
}

function answerCondition(
  f: AnswerAlias,
  q: CatalogField,
  c: ReportFilterCompare,
  path: string,
  today: string,
): SQL {
  if (q.type === "daterange") {
    if (c.op !== "active_on") {
      throw new CompileError(`${path}.op`, "A daterange question takes only active_on");
    }
    const p = datePeriod(scalar(c, path), `${path}.value`, today);
    return sql`(${f.valDateFrom} <= ${p.to}::date AND ${f.valDateTo} >= ${p.from}::date)`;
  }
  if (c.op === "active_on") {
    throw new CompileError(`${path}.op`, "active_on is for a daterange question");
  }
  switch (q.type) {
    case "boolean":
      return booleanCondition(sql`${f.valBool}`, c, path);
    case "number":
    case "money":
      return numberCondition(sql`${f.valNum}`, c, path);
    case "date":
      return dateCondition(sql`${f.valDateFrom}`, c, path, today);
    default: {
      const options = q.options ?? {};
      return textCondition(
        sql`${f.valOption}`,
        c,
        path,
        (v) => {
          if (typeof v !== "string" || !Object.hasOwn(options, v)) {
            throw new CompileError(`${path}.value`, `Not an option of ${q.id}`);
          }
          return v;
        },
        sql`text`,
      );
    }
  }
}

// ---------------------------------------------------------------------------------------------
// The definition.

function describe(spec: SourceSpec): string {
  switch (spec.kind) {
    case "answer":
      return spec.question === undefined ? "answers" : `answers of ${spec.question.id}`;
    case "visit":
      return "visit metrics";
    case "photo":
      return "photo metrics";
    case "plan":
      return "plan metrics";
    case "task":
      return "task metrics";
    case "user":
      return "staff metrics";
    case "order":
      return "order metrics";
    case "order_line":
      return "order line metrics";
  }
}

function field(catalog: ProjectCatalog, id: string, path: string): CatalogField {
  const f = catalog.fields.get(id);
  if (f === undefined) throw new CompileError(path, `Unknown field ${id}`);
  return f;
}

function dimensionSpec(
  catalog: ProjectCatalog,
  dim: ReportDimension,
  index: number,
  path: string,
): DimSpec {
  const ref = typeof dim === "string" ? { field: dim } : dim;
  const f = field(catalog, ref.field, typeof dim === "string" ? path : `${path}.field`);
  if (!f.dimension) throw new CompileError(path, `${f.id} is not a dimension`);
  if (ref.grain !== undefined && f.type !== "date") {
    throw new CompileError(`${path}.grain`, "grain is for a date dimension");
  }
  return { index, field: f, grain: ref.grain, path };
}

function metricSpec(catalog: ProjectCatalog, m: ReportMetric, index: number): MetricSpec {
  const path = `metrics.${index}`;
  const f = field(catalog, m.field, `${path}.field`);
  if (!f.metric) throw new CompileError(`${path}.field`, `${f.id} is not a metric`);
  if (!f.id.startsWith("q.")) {
    if (m.agg !== undefined) {
      throw new CompileError(`${path}.agg`, `${f.id} is already a number: no agg`);
    }
    return { index, field: f, agg: undefined, baseline: undefined, type: f.type };
  }
  if (m.agg === undefined) throw new CompileError(`${path}.agg`, `${f.id} needs an agg`);
  if (!f.aggs.includes(m.agg)) {
    throw new CompileError(`${path}.agg`, `${m.agg} does not apply to a ${f.type} question`);
  }
  let baseline: CatalogField | undefined;
  if (m.agg === "deviation_pct") {
    baseline = field(catalog, m.baseline ?? "", `${path}.baseline`);
    if (!baseline.id.startsWith("attr.product.")) {
      throw new CompileError(`${path}.baseline`, "baseline is a SKU attribute");
    }
  }
  return { index, field: f, agg: m.agg, baseline, type: metricType(f, m.agg) };
}

function metricType(q: CatalogField, agg: ReportAgg): ColumnType {
  switch (agg) {
    case "count":
      return "integer";
    case "share_true":
    case "share_false":
    case "share":
    case "share_visits":
    case "deviation_pct":
      return "percent";
    default:
      return q.type === "money" ? "money" : "number";
  }
}

function sourceOf(m: MetricSpec): { key: string; kind: SourceKind; share?: boolean } {
  const id = m.field.id;
  if (!id.startsWith("q.")) {
    const kind = SYSTEM_METRIC_SOURCE[id] as SourceKind;
    return { key: kind, kind };
  }
  if (m.field.type === "photo") {
    return m.agg === "share_visits"
      ? { key: "visit", kind: "visit" }
      : { key: "photo", kind: "photo" };
  }
  if (m.agg === "share") return { key: `${id}:share`, kind: "answer", share: true };
  return { key: id, kind: "answer" };
}

function sourceSpecs(dims: DimSpec[], metrics: MetricSpec[]): SourceSpec[] {
  const specs = new Map<string, SourceSpec>();
  for (const m of metrics) {
    const s = sourceOf(m);
    let spec = specs.get(s.key);
    if (spec === undefined) {
      spec = {
        key: s.key,
        kind: s.kind,
        question: s.kind === "answer" ? m.field : undefined,
        share: s.share === true,
        metrics: [],
      };
      specs.set(s.key, spec);
    }
    spec.metrics.push(m);
    if (s.share === true && !dims.some((d) => d.field.id === m.field.id)) {
      throw new CompileError(`metrics.${m.index}.agg`, `share needs ${m.field.id} as a dimension`);
    }
  }
  // Rows of a view without metrics, or with a question dimension, come from the answers of that
  // question (ADR-0065 п. 2); a view without metrics grouped by the SKU or the question — from the
  // answers of every question (the choices of the filters of «Answers», ADR-0087 п. 2); a view
  // without either — from visits.
  const questionDim = dims.find((d) => d.field.id.startsWith("q."));
  if (questionDim !== undefined) {
    const key = questionDim.field.id;
    if (!specs.has(key)) {
      specs.set(key, { key, kind: "answer", question: questionDim.field, metrics: [] });
    }
  } else if (specs.size === 0) {
    const byAnswer = dims.some((d) => ANSWER_FIELDS.test(d.field.id));
    specs.set(byAnswer ? "answer" : "visit", {
      key: byAnswer ? "answer" : "visit",
      kind: byAnswer ? "answer" : "visit",
      metrics: [],
    });
  }
  return [...specs.values()];
}

/** Fields of an answer that a visit does not have: its SKU and question. */
const ANSWER_FIELDS = /^(sys\.product|sys\.question|attr\.product\..+)$/;

interface Shape {
  dims: DimSpec[];
  metrics: MetricSpec[];
}

function shapeOf(def: ReportDefinition, catalog: ProjectCatalog): Shape {
  const dims: DimSpec[] = [];
  if (def.view === "table" || def.view === "pivot" || def.view === "chart") {
    def.rows.forEach((d, i) => {
      dims.push(dimensionSpec(catalog, d, dims.length, `rows.${i}`));
    });
    if (def.view !== "table") {
      (def.columns ?? []).forEach((d, i) => {
        dims.push(dimensionSpec(catalog, d, dims.length, `columns.${i}`));
      });
    }
  }
  const raw: ReportMetric[] = "metrics" in def ? (def.metrics ?? []) : [];
  const metrics = raw.map((m, i) => metricSpec(catalog, m, i));
  return { dims, metrics };
}

/** One branch of the UNION: a source grouped by the dimensions of the view. */
function branch(
  spec: SourceSpec,
  shape: Shape,
  def: ReportDefinition,
  ctx: CompileContext,
  counter: { next: number },
): { sql: SQL; heavy: boolean } {
  const src = new Source(spec, ctx, counter);
  const dims = shape.dims.map((d) => src.dimension(d));
  const own = new Map(spec.metrics.map((m) => [m.index, m]));
  const where = src.where(def.filters);
  const dimCols = dims.map((d, i) => sql`${d} AS ${ident(`c${i}`)}`);
  // Positions of the dimension columns: constants of this code, not values.
  const groupBy =
    dims.length === 0 ? sql`` : sql` GROUP BY ${list(dims.map((_, i) => sql.raw(String(i + 1))))}`;
  if (spec.share === true) {
    return { sql: shareBranch(src, spec, shape, dims, where), heavy: true };
  }
  const present: SQL[] = [];
  const metricCols = shape.metrics.map((m) => {
    let value = sql`NULL`;
    const mine = own.get(m.index);
    if (mine !== undefined) {
      value = src.metric(mine);
      present.push(isCounter(mine) ? sql`(${value}) > 0` : sql`(${value}) IS NOT NULL`);
    }
    return sql`(${value})::${metricCast(m.type)} AS ${ident(`m${m.index}`)}`;
  });
  // A group where every metric of this source is empty adds no row (a day of a staff member
  // without plan in «Plan completion»). Staff rows and rows of answers stay: they are the rows.
  const having =
    spec.kind === "user" || present.length === 0 || dims.length === 0
      ? sql``
      : sql` HAVING ${sql.join(present, sql` OR `)}`;
  const from = src.from();
  const select = list([...dimCols, ...metricCols]);
  return {
    sql: sql`SELECT ${select} FROM ${from} WHERE ${where}${groupBy}${having}`,
    heavy: src.heavy,
  };
}

/**
 * The share of an option (ADR-0065 п. 4): answers with the option among the answers of the group
 * without the question dimension. Distinct answers per group first, then the first row of each
 * answer in its partition counts it once in the whole.
 */
function shareBranch(src: Source, spec: SourceSpec, shape: Shape, dims: SQL[], where: SQL): SQL {
  const q = spec.question as CatalogField;
  const partition = shape.dims.filter((d) => d.field.id !== q.id).map((d) => ident(`c${d.index}`));
  const over = partition.length === 0 ? sql`()` : sql`(PARTITION BY ${list(partition)})`;
  const answers = sql`${A.visitId}::text || coalesce(${A.productId}::text, '')`;
  const inner = sql`SELECT DISTINCT ${list([
    ...dims.map((d, i) => sql`${d} AS ${ident(`c${i}`)}`),
    sql`${answers} AS ${ident("ans")}`,
  ])} FROM ${src.from()} WHERE ${where}`;
  const firstOver =
    partition.length === 0
      ? sql`(PARTITION BY ${ident("ans")})`
      : sql`(PARTITION BY ${list([...partition, ident("ans")])})`;
  const flagged = sql`SELECT *, (row_number() OVER ${firstOver} = 1)::int AS ${ident("first")} FROM (${inner}) AS ${ident("x")}`;
  const own = new Set(spec.metrics.map((m) => m.index));
  const metricCols = shape.metrics.map((m) => {
    const value = own.has(m.index)
      ? sql`100.0 * count(*) / nullif(sum(sum(${ident("first")})) OVER ${over}, 0)`
      : sql`NULL`;
    return sql`(${value})::${metricCast(m.type)} AS ${ident(`m${m.index}`)}`;
  });
  const dimCols = shape.dims.map((d) => ident(`c${d.index}`));
  const groupBy = dimCols.length === 0 ? sql`` : sql` GROUP BY ${list(dimCols)}`;
  return sql`SELECT ${list([...dimCols, ...metricCols])} FROM (${flagged}) AS ${ident("y")}${groupBy}`;
}

const LABEL_TABLES = {
  user: { table: dimUser, alias: alias(dimUser, "lu"), name: "lu" },
  outlet: { table: dimOutlet, alias: alias(dimOutlet, "lo"), name: "lo" },
  product: { table: dimProduct, alias: alias(dimProduct, "lp"), name: "lp" },
} as const;

function labelOf(type: FieldType, value: SQL): SQL | undefined {
  if (type === "user") {
    const { table, alias: a, name } = LABEL_TABLES.user;
    return sql`(SELECT ${a.name} FROM ${table} AS ${ident(name)} WHERE ${a.projectId} = sfa_current_project_id() AND ${a.userId} = ${value})`;
  }
  if (type === "outlet") {
    const { table, alias: a, name } = LABEL_TABLES.outlet;
    return sql`(SELECT ${a.name} FROM ${table} AS ${ident(name)} WHERE ${a.outletId} = ${value})`;
  }
  if (type === "product") {
    const { table, alias: a, name } = LABEL_TABLES.product;
    return sql`(SELECT ${a.name} FROM ${table} AS ${ident(name)} WHERE ${a.productId} = ${value})`;
  }
  return undefined;
}

function columnsOf(def: ReportDefinition, shape: Shape, catalog: ProjectCatalog): ReportColumn[] {
  const rawDims =
    def.view === "table" || def.view === "pivot" || def.view === "chart"
      ? [...def.rows, ...(def.view === "table" ? [] : (def.columns ?? []))]
      : [];
  const dims = shape.dims.map((d, i): ReportColumn => {
    const raw = rawDims[i];
    const label = typeof raw === "object" ? raw.label : undefined;
    return {
      field: d.field.id,
      kind: "dimension",
      label: label ?? d.field.label,
      type: d.field.type,
      grain: d.field.type === "date" ? (d.grain ?? "day") : undefined,
      options: d.field.options,
    };
  });
  const rawMetrics = "metrics" in def ? (def.metrics ?? []) : [];
  const metrics = shape.metrics.map(
    (m, i): ReportColumn => ({
      field: m.field.id,
      kind: "metric",
      label: rawMetrics[i]?.label ?? (m.agg ? `${m.field.label}, ${m.agg}` : m.field.label),
      type: m.type,
      agg: m.agg,
      currency: m.type === "money" ? catalog.currency : undefined,
    }),
  );
  return [...dims, ...metrics];
}

/**
 * Compiles a definition that passed `parseReportDefinition`. Throws {@link CompileError} when the
 * catalog refuses it: an unknown field, an aggregate that does not fit, fields of sources that
 * cannot be combined, an operator or value that does not fit the field.
 */
export function compileReport(def: ReportDefinition, ctx: CompileContext): CompiledReport {
  if (def.view === "photos") return compilePhotos(def, ctx);
  if (def.view === "answers") return compileAnswers(def, ctx);
  const shape = shapeOf(def, ctx.catalog);
  const specs = sourceSpecs(shape.dims, shape.metrics);
  const counter = { next: 0 };
  const branches = specs.map((s) => branch(s, shape, def, ctx, counter));
  const union = sql.join(
    branches.map((b) => sql`(${b.sql})`),
    sql` UNION ALL `,
  );
  const s = (name: string) => sql`${ident("s")}.${ident(name)}`;
  const columns = columnsOf(def, shape, ctx.catalog);
  const out: SQL[] = [];
  const labelled: number[] = [];
  shape.dims.forEach((d, i) => {
    const value = s(`c${i}`);
    const shown =
      d.field.type === "date"
        ? sql`to_char(${value}, 'YYYY-MM-DD')`
        : d.field.type === "boolean" || d.field.type === "order"
          ? value
          : sql`${value}::text`;
    out.push(sql`${shown} AS ${ident(`c${i}`)}`);
    const label = labelOf(d.field.type, value);
    if (label !== undefined) {
      out.push(sql`${label} AS ${ident(`l${i}`)}`);
      labelled.push(i);
    }
  });
  shape.metrics.forEach((m) => {
    const i = shape.dims.length + m.index;
    const value = sql`max(${s(`m${m.index}`)})`;
    if (m.type === "datetime") {
      out.push(
        sql`to_char(${value} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS ${ident(`c${i}`)}`,
      );
    } else if (isCounter(m)) {
      out.push(sql`coalesce(${value}, 0)::int AS ${ident(`c${i}`)}`);
    } else {
      out.push(sql`${value} AS ${ident(`c${i}`)}`);
    }
  });
  if (out.length === 0) out.push(sql`1 AS ${ident("c0")}`);
  const groupBy =
    shape.dims.length === 0 ? sql`` : sql` GROUP BY ${list(shape.dims.map((_, i) => s(`c${i}`)))}`;
  let tail = sql``;
  let limit: number | undefined;
  if (def.view !== "kpi") {
    tail = sql` ORDER BY ${orderBy(def, shape, labelled)}`;
    limit = ctx.rowLimit ?? def.limit ?? DEFAULT_LIMIT;
    tail = sql`${tail} LIMIT ${limit + 1}`;
  }
  const query = sql`SELECT ${list(out)} FROM (${union}) AS ${ident("s")}${groupBy}${tail}`;
  return {
    query,
    columns,
    labelled,
    heavy: branches.some((b) => b.heavy),
    sources: specs.map((x) => x.key),
    limit,
  };
}

function orderBy(def: ReportDefinition, shape: Shape, labelled: number[]): SQL {
  const keys: SQL[] = [];
  const used = new Set<number>();
  const dimKey = (i: number, dir: "asc" | "desc") => {
    const d = dir === "asc" ? sql`ASC` : sql`DESC`;
    const parts = labelled.includes(i)
      ? [sql`${ident(`l${i}`)} ${d} NULLS LAST`, sql`${ident(`c${i}`)} ${d}`]
      : [sql`${ident(`c${i}`)} ${d} NULLS LAST`];
    keys.push(...parts);
    used.add(i);
  };
  const sort = "sort" in def ? (def.sort ?? []) : [];
  sort.forEach((s, n) => {
    if ("metric" in s) {
      const i = shape.dims.length + s.metric;
      keys.push(sql`${ident(`c${i}`)} ${s.dir === "asc" ? sql`ASC` : sql`DESC`} NULLS LAST`);
      return;
    }
    const i = shape.dims.findIndex((d) => d.field.id === s.field);
    if (i < 0)
      throw new CompileError(`sort.${n}.field`, `${s.field} is not a dimension of the view`);
    dimKey(i, s.dir);
  });
  shape.dims.forEach((_, i) => {
    if (!used.has(i)) dimKey(i, "asc");
  });
  if (keys.length === 0) keys.push(sql`1`);
  return list(keys);
}

/** Columns of the photo feed (`view: photos`): rows of `fact_photo`, newest first. */
export function photoColumns(): ReportColumn[] {
  const m = messages().reportTexts.columns;
  const sys = (field: ReportSystemField) => reportFieldLabel(field, currentLocale());
  return [
    { field: "photo.id", kind: "dimension", label: m.photo, type: "text" },
    { field: "photo.visit_id", kind: "dimension", label: m.visit, type: "text" },
    { field: "sys.date", kind: "dimension", label: sys("sys.date"), type: "date", grain: "day" },
    { field: "sys.user", kind: "dimension", label: sys("sys.user"), type: "user" },
    { field: "sys.outlet", kind: "dimension", label: sys("sys.outlet"), type: "outlet" },
    { field: "sys.product", kind: "dimension", label: sys("sys.product"), type: "product" },
    { field: "photo.question", kind: "dimension", label: m.question, type: "text" },
    { field: "photo.task_id", kind: "dimension", label: m.task, type: "text" },
    { field: "photo.source", kind: "dimension", label: m.source, type: "text" },
    { field: "photo.taken_at", kind: "dimension", label: m.takenAt, type: "datetime" },
    { field: "photo.old_photo", kind: "dimension", label: m.oldPhoto, type: "boolean" },
  ];
}

function compilePhotos(def: ReportDefinition, ctx: CompileContext): CompiledReport {
  const limit = ctx.rowLimit ?? PHOTOS_LIMIT;
  const spec: SourceSpec = { key: "photo", kind: "photo", metrics: [] };
  const src = new Source(spec, ctx, { next: 0 });
  const where = src.where(def.filters);
  const label = (type: FieldType, value: SQL, i: number) =>
    sql`${labelOf(type, value) as SQL} AS ${ident(`l${i}`)}`;
  const select = list([
    sql`${P.photoId}::text AS ${ident("c0")}`,
    sql`${P.visitId}::text AS ${ident("c1")}`,
    sql`to_char(${P.visitDate}, 'YYYY-MM-DD') AS ${ident("c2")}`,
    sql`${P.userId}::text AS ${ident("c3")}`,
    label("user", sql`${P.userId}`, 3),
    sql`${P.outletId}::text AS ${ident("c4")}`,
    label("outlet", sql`${P.outletId}`, 4),
    sql`${P.productId}::text AS ${ident("c5")}`,
    label("product", sql`${P.productId}`, 5),
    sql`${P.questionKey} AS ${ident("c6")}`,
    sql`${P.taskId}::text AS ${ident("c7")}`,
    sql`${P.source}::text AS ${ident("c8")}`,
    sql`to_char(${P.takenAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS ${ident("c9")}`,
    sql`${P.oldPhoto} AS ${ident("c10")}`,
  ]);
  const query = sql`SELECT ${select} FROM ${src.from()} WHERE ${P.deletedAt} IS NULL AND ${where} ORDER BY ${P.visitDate} DESC, ${P.takenAt} DESC, ${P.photoId} LIMIT ${limit + 1}`;
  return {
    query,
    columns: photoColumns(),
    labelled: [3, 4, 5],
    heavy: src.heavy,
    sources: ["photo"],
    limit,
  };
}

// ---------------------------------------------------------------------------------------------
// «Answers» (ADR-0087): a row per answer, fixed columns, newest first, pages of 500.

/**
 * Columns of «Answers» (ADR-0087 п. 4). Without `sys.user` in the catalog (names hidden from the
 * observer) the staff column is text «Staff member», without the id.
 */
export function answersColumns(catalog: ProjectCatalog): ReportColumn[] {
  const dim = (field: string, label: string, type: ColumnType): ReportColumn => ({
    field,
    kind: "dimension",
    label,
    type,
  });
  const m = messages();
  const sys = (field: ReportSystemField) => reportFieldLabel(field, currentLocale());
  const { attributes, columns } = m.reportTexts;
  return [
    { ...dim("sys.date", sys("sys.date"), "date"), grain: "day" },
    dim("sys.outlet", sys("sys.outlet"), "outlet"),
    dim("attr.outlet.chain", attributes.chain ?? "chain", "text"),
    dim("attr.outlet.region", attributes.region ?? "region", "text"),
    dim("sys.user", m.reports.staffMember, catalog.fields.has("sys.user") ? "user" : "text"),
    {
      ...dim("sys.question", sys("sys.question"), "question"),
      options: catalog.fields.get("sys.question")?.options,
    },
    dim("sys.product", sys("sys.product"), "product"),
    { ...dim("answer.value", columns.value, "answer"), currency: catalog.currency },
    { ...dim("answer.type", columns.type, "text"), hidden: true },
    { ...dim("answer.visit", columns.visit, "text"), hidden: true },
  ];
}

/** Columns of the row key of «Answers»: date, visit, question, SKU. */
const ANSWERS_KEY = [0, 9, 5, 6] as const;

const dayNumber = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;

/**
 * The period of «Answers» is up to {@link ANSWERS_MAX_DAYS} days (RFC-5): a condition on `sys.date`
 * of the top level (the filter itself or an item of its `all`) must bound it.
 */
function checkAnswersPeriod(filter: ReportFilter | undefined, today: string): void {
  const top = filter === undefined ? [] : "all" in filter ? filter.all : [filter];
  const bounded = top.some((f, i) => {
    if (!("field" in f) || f.field !== "sys.date") return false;
    const path = "all" in (filter as ReportFilter) ? `filters.all.${i}.value` : "filters.value";
    let period: Period | undefined;
    if (f.op === "between" && isRange(f.value)) {
      period = {
        from: datePeriod(f.value.from, `${path}.from`, today).from,
        to: datePeriod(f.value.to, `${path}.to`, today).to,
      };
    } else if ((f.op === "between" || f.op === "eq") && !Array.isArray(f.value)) {
      period = datePeriod(f.value, path, today);
    }
    return period !== undefined && dayNumber(period.to) - dayNumber(period.from) < ANSWERS_MAX_DAYS;
  });
  if (!bounded) {
    throw new CompileError("filters", `Answers: the period is up to ${ANSWERS_MAX_DAYS} days`);
  }
}

/** Rows after `key` in the order of «Answers» (date descending, then visit, question, SKU). */
function afterKey(key: AnswersKey, date: SQL, visit: SQL, question: SQL, product: SQL): SQL {
  const rest = sql`(${visit}, ${question}, coalesce(${product}::text, '')) > (${key.visitId}::uuid, ${key.question}::text, ${key.product}::text)`;
  return sql`(${date} < ${key.date}::date OR (${date} = ${key.date}::date AND ${rest}))`;
}

function compileAnswers(def: AnswersReport, ctx: CompileContext): CompiledReport {
  checkAnswersPeriod(def.filters, ctx.today);
  const counter = { next: 0 };
  // Types and option labels of the questions by key, as parameters (ADR-0087 п. 4).
  const types: Record<string, string> = {};
  const options: Record<string, Record<string, string>> = {};
  for (const f of ctx.catalog.fields.values()) {
    if (!f.id.startsWith("q.")) continue;
    types[questionKey(f)] = f.type;
    if (f.options !== undefined) options[questionKey(f)] = f.options;
  }
  const after = (date: SQL, visit: SQL, question: SQL, product: SQL) =>
    ctx.after === undefined
      ? sql``
      : sql` AND ${afterKey(ctx.after, date, visit, question, product)}`;
  const columns = (src: { d: SQL; v: SQL; q: SQL; p: SQL; u: SQL; o: SQL }, t: SQL, val: SQL) =>
    list([
      sql`${src.d} AS ${ident("d")}`,
      sql`${src.v} AS ${ident("vid")}`,
      sql`${src.q} AS ${ident("qk")}`,
      sql`${src.p} AS ${ident("pid")}`,
      sql`${src.u} AS ${ident("uid")}`,
      sql`${src.o} AS ${ident("oid")}`,
      sql`${t} AS ${ident("t")}`,
      sql`${val} AS ${ident("val")}`,
    ]);

  // Answers of every question; the options of a multiselect make one row.
  const answers = new Source({ key: "answer", kind: "answer", metrics: [] }, ctx, counter);
  const answerWhere = answers.where(def.filters);
  const type = sql`(${JSON.stringify(types)}::jsonb ->> ${A.questionKey})`;
  const option = sql`coalesce(${JSON.stringify(options)}::jsonb -> ${A.questionKey} ->> ${A.valOption}, ${A.valOption})`;
  const day = (d: SQL) => sql`to_char(${d}, 'YYYY-MM-DD')`;
  const value = sql`CASE ${type}
    WHEN 'boolean' THEN bool_or(${A.valBool})::text
    WHEN 'number' THEN max(${A.valNum})::text
    WHEN 'money' THEN max(${A.valNum})::text
    WHEN 'date' THEN ${day(sql`min(${A.valDateFrom})`)}
    WHEN 'daterange' THEN ${day(sql`min(${A.valDateFrom})`)} || '/' || ${day(sql`min(${A.valDateTo})`)}
    WHEN 'select' THEN min(${option})
    WHEN 'multiselect' THEN string_agg(${option}, ', ' ORDER BY ${option})
    ELSE max(${A.valText}) END`;
  const a = {
    d: sql`${A.visitDate}`,
    v: sql`${A.visitId}`,
    q: sql`${A.questionKey}`,
    p: sql`${A.productId}`,
    u: sql`${A.userId}`,
    o: sql`${A.outletId}`,
  };
  const answerBranch = sql`SELECT ${columns(a, sql`coalesce(${type}, 'text')`, value)} FROM ${answers.from()} WHERE ${answerWhere}${after(a.d, a.v, a.q, a.p)} GROUP BY 1, 2, 3, 4, 5, 6`;

  // Photo questions are not answers of the marts: their rows count the photos (ADR-0087 п. 3).
  const photos = new Source({ key: "photo", kind: "photo", metrics: [] }, ctx, counter);
  const photoWhere = photos.where(def.filters);
  const p = {
    d: sql`${P.visitDate}`,
    v: sql`${P.visitId}`,
    q: sql`${P.questionKey}`,
    p: sql`${P.productId}`,
    u: sql`${P.userId}`,
    o: sql`${P.outletId}`,
  };
  const photoBranch = sql`SELECT ${columns(p, sql`'photo'`, sql`count(*)::text`)} FROM ${photos.from()} WHERE ${P.questionKey} IS NOT NULL AND ${photoWhere}${after(p.d, p.v, p.q, p.p)} GROUP BY 1, 2, 3, 4, 5, 6`;

  const s = (name: string) => sql`${ident("s")}.${ident(name)}`;
  const lo = LABEL_TABLES.outlet.alias;
  const lu = LABEL_TABLES.user.alias;
  const lp = LABEL_TABLES.product.alias;
  const staff = ctx.catalog.fields.has("sys.user");
  const select = list([
    sql`to_char(${s("d")}, 'YYYY-MM-DD') AS ${ident("c0")}`,
    sql`${s("oid")}::text AS ${ident("c1")}`,
    sql`${lo.name} AS ${ident("l1")}`,
    sql`${lo.chain} AS ${ident("c2")}`,
    sql`${lo.region} AS ${ident("c3")}`,
    ...(staff
      ? [sql`${s("uid")}::text AS ${ident("c4")}`, sql`${lu.name} AS ${ident("l4")}`]
      : [sql`${messages().reports.staffMember}::text AS ${ident("c4")}`]),
    sql`${s("qk")} AS ${ident("c5")}`,
    sql`${s("pid")}::text AS ${ident("c6")}`,
    sql`${lp.name} AS ${ident("l6")}`,
    sql`${s("val")} AS ${ident("c7")}`,
    sql`${s("t")} AS ${ident("c8")}`,
    sql`${s("vid")}::text AS ${ident("c9")}`,
  ]);
  const joins = sql.join(
    [
      sql`LEFT JOIN ${dimOutlet} AS ${ident("lo")} ON ${lo.outletId} = ${s("oid")}`,
      ...(staff
        ? [
            sql`LEFT JOIN ${dimUser} AS ${ident("lu")} ON ${lu.projectId} = sfa_current_project_id() AND ${lu.userId} = ${s("uid")}`,
          ]
        : []),
      sql`LEFT JOIN ${dimProduct} AS ${ident("lp")} ON ${lp.productId} = ${s("pid")}`,
    ],
    sql` `,
  );
  const limit = ctx.rowLimit ?? ANSWERS_PAGE_SIZE;
  const query = sql`SELECT ${select} FROM ((${answerBranch}) UNION ALL (${photoBranch})) AS ${ident("s")} ${joins} ORDER BY ${s("d")} DESC, ${s("vid")}, ${s("qk")}, coalesce(${s("pid")}::text, '') LIMIT ${limit + 1}`;
  return {
    query,
    columns: answersColumns(ctx.catalog),
    labelled: staff ? [1, 4, 6] : [1, 6],
    heavy: true,
    sources: ["answer", "photo"],
    limit,
    keyColumns: ANSWERS_KEY,
  };
}
