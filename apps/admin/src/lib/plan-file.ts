// The plan rules import file on the admin side (task 3.2, ADR-0039 п. 1): the template to download.
// Choosing, checking and encoding a file is the same as for outlets (outlet-file.ts).
import { csvText, type Template } from "./outlet-file";

/**
 * Known columns of the rules file, in the order of `ImportPlanRulesRequest` of admin.yaml
 * (plan-file.test.ts compares them). `weekdays` — ISO numbers or Mon…Sun; `date` instead of it — a
 * one-off visit; an empty `valid_from` — today of the project.
 */
export const PLAN_TEMPLATE_COLUMNS = [
  "user_email",
  "outlet_code",
  "weekdays",
  "cycle_weeks",
  "valid_from",
  "valid_to",
  "date",
  "template_key",
  "position",
  "active",
] as const;

const PLAN_EXAMPLE_ROWS = [
  // Every Monday and Thursday from today, first in the day.
  ["field.worker@example.com", "SHOP-001", "Mon Thu", "1", "", "", "", "", "1", "true"],
  // Every other Friday, second in the day.
  ["field.worker@example.com", "SHOP-002", "Fri", "2", "", "", "", "", "2", "true"],
];

export const PLAN_TEMPLATE: Template = {
  fileName: "visit-plan-template.csv",
  csv: () => csvText([PLAN_TEMPLATE_COLUMNS, ...PLAN_EXAMPLE_ROWS]),
};
