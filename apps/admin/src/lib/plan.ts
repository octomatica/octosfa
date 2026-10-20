// The visit plan on the admin side (task 3.2, ADR-0039): rules as text, the fields of the rule form,
// their checks and the requests the form sends. The limits mirror CreatePlanRuleRequest of
// contracts/openapi/admin.yaml (plan.test.ts compares them with the file); the API stays the
// authority.
import type { components } from "@sfa/api-client";
import { ApiError, CANNOT_REACH } from "./errors";
import { dateText } from "./visit-format";

type PlanRule = components["schemas"]["PlanRule"];
type CreatePlanRuleRequest = components["schemas"]["CreatePlanRuleRequestInput"];
type UpdatePlanRuleRequest = components["schemas"]["UpdatePlanRuleRequestInput"];

/** ISO weekdays 1–7, Monday first. */
export const WEEKDAYS = [
  { day: 1, short: "Mon" },
  { day: 2, short: "Tue" },
  { day: 3, short: "Wed" },
  { day: 4, short: "Thu" },
  { day: 5, short: "Fri" },
  { day: 6, short: "Sat" },
  { day: 7, short: "Sun" },
] as const;

export const CYCLE_WEEKS_MAX = 52;
export const POSITION_MAX = 1_000_000;

const shortDay = (day: number) => WEEKDAYS.find((d) => d.day === day)?.short ?? String(day);
const date = (value: string) => dateText(value) ?? value;

/** The days of a rule: «Mon, Thu», «Every 2 weeks: Mon», «Once: 21 Oct 2026». */
export function daysText(rule: Pick<PlanRule, "weekdays" | "cycle_weeks" | "valid_from">): string {
  if (rule.weekdays === null) return `Once: ${date(rule.valid_from)}`;
  const days = [...rule.weekdays]
    .sort((a, b) => a - b)
    .map(shortDay)
    .join(", ");
  return rule.cycle_weeks > 1 ? `Every ${rule.cycle_weeks} weeks: ${days}` : days;
}

/** Validity of a repeating rule: «20 Oct 2026 – 31 Dec 2026», «From 20 Oct 2026»; one-off — «—». */
export function periodText(rule: Pick<PlanRule, "weekdays" | "valid_from" | "valid_to">): string {
  if (rule.weekdays === null) return "—";
  return rule.valid_to
    ? `${date(rule.valid_from)} – ${date(rule.valid_to)}`
    : `From ${date(rule.valid_from)}`;
}

/**
 * `YYYY-MM-DD` of `now` in `timeZone` — the project's, as the server counts «today» (ADR-0039) —
 * or in the browser's time zone while the project is not loaded.
 */
export function localDate(now: Date = new Date(), timeZone?: string): string {
  if (timeZone) return new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** An outlet as the form shows it. */
export interface PlanOutlet {
  id: string;
  external_code: string;
  name: string;
}

export type RuleKind = "repeating" | "once";

/** What the fields of the rule form hold: text as typed. */
export interface PlanRuleFormValues {
  user_id: string;
  outlet: PlanOutlet | null;
  kind: RuleKind;
  weekdays: number[];
  cycle_weeks: string;
  valid_from: string;
  valid_to: string;
  /** Date of a one-off visit. */
  date: string;
  /** Empty — any applicable template. */
  template_key: string;
  position: string;
}

export type PlanRuleField =
  | "user_id"
  | "outlet_id"
  | "weekdays"
  | "cycle_weeks"
  | "valid_from"
  | "valid_to"
  | "date"
  | "template_key"
  | "position";

/** Errors by field; `form` — not about a field. */
export type PlanRuleFormErrors = Partial<Record<PlanRuleField | "form", string>>;

/** The fields of a stored rule, or those of a new one starting `today`. */
export function ruleFormValues(today: string, rule?: PlanRule): PlanRuleFormValues {
  if (!rule) {
    return {
      user_id: "",
      outlet: null,
      kind: "repeating",
      weekdays: [],
      cycle_weeks: "1",
      valid_from: today,
      valid_to: "",
      date: today,
      template_key: "",
      position: "",
    };
  }
  const once = rule.weekdays === null;
  return {
    user_id: rule.user.id,
    outlet: rule.outlet,
    kind: once ? "once" : "repeating",
    weekdays: rule.weekdays ?? [],
    cycle_weeks: String(rule.cycle_weeks),
    valid_from: once ? today : rule.valid_from,
    valid_to: once ? "" : (rule.valid_to ?? ""),
    date: once ? rule.valid_from : today,
    template_key: rule.template_key ?? "",
    position: rule.position === null ? "" : String(rule.position),
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: string) => DATE.test(value) && dateText(value) !== undefined;

/** A whole number from `min` to `max` as typed; `undefined` — not one. */
function wholeNumber(value: string, min: number, max: number): number | undefined {
  const s = value.trim();
  if (!/^\d+$/.test(s)) return undefined;
  const n = Number(s);
  return n >= min && n <= max ? n : undefined;
}

/** The checks of the form; empty — the request may go. `isNew` checks the employee and outlet. */
export function validateRuleForm(v: PlanRuleFormValues, isNew: boolean): PlanRuleFormErrors {
  const errors: PlanRuleFormErrors = {};
  if (isNew && !v.user_id) errors.user_id = "Choose an employee";
  if (isNew && !v.outlet) errors.outlet_id = "Choose an outlet";
  if (v.kind === "repeating") {
    if (v.weekdays.length === 0) errors.weekdays = "Choose at least one day";
    if (wholeNumber(v.cycle_weeks, 1, CYCLE_WEEKS_MAX) === undefined) {
      errors.cycle_weeks = `A whole number from 1 to ${CYCLE_WEEKS_MAX}`;
    }
    if (!isDate(v.valid_from)) errors.valid_from = "Choose the first day";
    if (v.valid_to && !isDate(v.valid_to)) errors.valid_to = "Not a date";
    else if (v.valid_to && !errors.valid_from && v.valid_to < v.valid_from) {
      errors.valid_to = "Not before the first day";
    }
  } else if (!isDate(v.date)) {
    errors.date = "Choose the day of the visit";
  }
  if (v.position.trim() && wholeNumber(v.position, 0, POSITION_MAX) === undefined) {
    errors.position = `A whole number from 0 to ${POSITION_MAX}`;
  }
  return errors;
}

/** Fields of both requests; the form has checked them (`validateRuleForm`). */
function fields(v: PlanRuleFormValues) {
  const position = v.position.trim();
  const common = {
    template_key: v.template_key || null,
    position: position ? Number(position) : null,
  };
  if (v.kind === "once") {
    return { ...common, weekdays: null, cycle_weeks: 1, valid_from: v.date, valid_to: null };
  }
  return {
    ...common,
    weekdays: [...v.weekdays].sort((a, b) => a - b),
    cycle_weeks: Number(v.cycle_weeks.trim()),
    valid_from: v.valid_from,
    valid_to: v.valid_to || null,
  };
}

/** A new rule of the form. */
export function createRuleRequest(v: PlanRuleFormValues): CreatePlanRuleRequest {
  return { user_id: v.user_id, outlet_id: v.outlet?.id ?? "", ...fields(v) };
}

/** The change of a rule: everything but the employee and the outlet, which a rule keeps. */
export function updateRuleRequest(v: PlanRuleFormValues): UpdatePlanRuleRequest {
  return fields(v);
}

const FIELD_OF_PATH = /^body\/([a-z_]+)(?:\/\S*)?\s*(.*)$/;
const API_FIELDS = new Set<string>([
  "user_id",
  "outlet_id",
  "weekdays",
  "cycle_weeks",
  "valid_from",
  "valid_to",
  "template_key",
  "position",
]);

/**
 * A refused save, next to the field it is about (`body/<field> …` of the API). The first day of a
 * one-off visit is its date field.
 */
export function ruleFormErrors(err: unknown, kind: RuleKind): PlanRuleFormErrors {
  if (!(err instanceof ApiError)) return { form: CANNOT_REACH };
  const match = FIELD_OF_PATH.exec(err.message);
  const field = match?.[1];
  if (err.status === 400 && match && field && API_FIELDS.has(field)) {
    const text = match[2] || err.message;
    if (kind === "once" && (field === "valid_from" || field === "valid_to")) return { date: text };
    return { [field]: text };
  }
  return { form: err.message };
}

type WithoutTemplate = components["schemas"]["PublishedConfigDraft"]["plan_rules_without_template"];

/**
 * The warning of a publication whose version dropped templates of active plan rules (ADR-0039
 * п. 3); `undefined` — none did.
 */
export function withoutTemplateText(list: WithoutTemplate): string | undefined {
  const total = list.reduce((sum, t) => sum + t.rules, 0);
  if (total === 0) return undefined;
  const templates = list.map((t) => `${t.template_key} (${t.rules})`).join(", ");
  const rules = total === 1 ? "1 plan rule uses" : `${total} plan rules use`;
  const which = list.length === 1 ? "a template that is" : "templates that are";
  return `${rules} ${which} not in this version: ${templates}. Their planned visits show “No visit form”.`;
}
