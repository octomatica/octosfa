// Links of visits to planned visits when the plan changes (task 3.2, ADR-0036 п. 1): a visit is
// linked to the active planned visit with its user, outlet and local date, whoever started it.
// Runs inside the transaction of the plan change, with the project context; `plans` says which
// planned visit each day has, so this module touches only its own table.
import { sql, type Transaction } from "@sfa/db";

/** A day of a user at an outlet and its active planned visit; `null` — the day has none. */
export interface PlanDay {
  userId: string;
  outletId: string;
  date: string;
  planId: string | null;
}

const CHUNK = 1000;

const array = (values: readonly (string | null)[]) =>
  `{${values.map((v) => (v === null ? "NULL" : v)).join(",")}}`;

/** Visits of the days get the planned visit of their day; a visit linked right is not written. */
export async function relinkPlanDays(tx: Transaction, days: readonly PlanDay[]): Promise<void> {
  for (let i = 0; i < days.length; i += CHUNK) {
    const chunk = days.slice(i, i + CHUNK);
    await tx.execute(sql`
      UPDATE visit v
      SET visit_plan_id = d.plan_id
      FROM unnest(
        ${array(chunk.map((d) => d.userId))}::uuid[],
        ${array(chunk.map((d) => d.outletId))}::uuid[],
        ${array(chunk.map((d) => d.date))}::date[],
        ${array(chunk.map((d) => d.planId))}::uuid[]
      ) AS d(user_id, outlet_id, day, plan_id)
      WHERE v.user_id = d.user_id AND v.outlet_id = d.outlet_id AND v.local_date = d.day
        AND v.visit_plan_id IS DISTINCT FROM d.plan_id`);
  }
}
