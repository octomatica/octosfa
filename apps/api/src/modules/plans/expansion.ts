// Expansion of the plan of one project into `visit_plan` (task 3.2, ADR-0039 п. 5), inside the
// caller's transaction with the project context. The caller has taken the `change_seq` lock first
// (ADR-0019 п. 1).
import type { Transaction } from "@sfa/db";
import type { PlanOutlets } from "../catalog/index.ts";
import { pushOutbox } from "../push/index.ts";
import { reportsOutbox } from "../reports/index.ts";
import type { PlanLinks } from "../visits/index.ts";
import { addDays, expand, localDate, type PlannedVisit, windowOf } from "./expand.ts";
import { type Pair, type PlanRow, planRepository } from "./repository.ts";

export interface ExpansionDeps {
  outlets: Pick<PlanOutlets, "byId">;
  links: PlanLinks;
}

export interface ExpansionScope {
  tenantId: string;
  projectId: string;
  /** Time zone of the project: its «today» bounds the window (ADR-0039 п. 5). */
  timezone: string;
  now: Date;
  /** Only these pairs; `undefined` — the whole project (daily expansion). */
  pairs?: readonly Pair[] | undefined;
}

export interface ExpansionResult {
  created: number;
  changed: number;
  removed: number;
}

const key = (v: { userId: string; outletId: string; date: string }) =>
  `${v.userId}|${v.outletId}|${v.date}`;

/**
 * Brings the planned visits of the scope in line with the active rules for the days from each
 * outlet's «today» to the end of the window; earlier days stay as they are. A row without changes
 * is not written; visits of the changed days are linked again (ADR-0036 п. 1).
 */
export async function expandPlan(
  tx: Transaction,
  deps: ExpansionDeps,
  scope: ExpansionScope,
): Promise<ExpansionResult> {
  if (scope.pairs !== undefined && scope.pairs.length === 0) {
    return { created: 0, changed: 0, removed: 0 };
  }
  const projectToday = localDate(scope.timezone, scope.now);
  const rules = await planRepository.activeRules(tx, scope.pairs);
  // A time zone is at most 26 hours away from another: two days back covers every outlet's today.
  const stored = await planRepository.planRows(tx, addDays(projectToday, -2), scope.pairs);
  const outlets = await deps.outlets.byId(tx, [
    ...rules.map((r) => r.outletId),
    ...stored.map((r) => r.outletId),
  ]);

  const todayOf = new Map<string, string>();
  const outletToday = (outletId: string) => {
    let today = todayOf.get(outletId);
    if (today === undefined) {
      const outlet = outlets.get(outletId);
      today = outlet ? localDate(outlet.timezone, scope.now) : projectToday;
      todayOf.set(outletId, today);
    }
    return today;
  };
  const desired = expand(rules, (outletId) =>
    outlets.get(outletId)?.active ? windowOf(outletToday(outletId), projectToday) : undefined,
  );

  // Rows of the past (before the outlet's today) are never touched.
  const current = new Map<string, PlanRow>();
  for (const row of stored) if (row.date >= outletToday(row.outletId)) current.set(key(row), row);

  const inserts: PlannedVisit[] = [];
  const updates: {
    id: string;
    ruleId: string;
    templateKey: string | null;
    position: number | null;
  }[] = [];
  const links: { userId: string; outletId: string; date: string; planId: string | null }[] = [];
  const updatedDates: string[] = [];
  /** Visits of an outlet's today or tomorrow that changed: their people sync (ADR-0118). */
  const soon = new Set<string>();
  const touch = (v: { userId: string; outletId: string; date: string }) => {
    if (v.date <= addDays(outletToday(v.outletId), 1)) soon.add(v.userId);
  };
  for (const visit of desired) {
    const row = current.get(key(visit));
    current.delete(key(visit));
    if (!row) inserts.push(visit);
    else if (
      !row.active ||
      row.ruleId !== visit.ruleId ||
      row.templateKey !== visit.templateKey ||
      row.position !== visit.position
    ) {
      updatedDates.push(visit.date);
      touch(visit);
      updates.push({
        id: row.id,
        ruleId: visit.ruleId,
        templateKey: visit.templateKey,
        position: visit.position,
      });
      if (!row.active) links.push({ ...visit, planId: row.id });
    }
  }
  const removed = [...current.values()].filter((row) => row.active);
  for (const visit of [...inserts, ...removed]) touch(visit);

  const ctx = { tenantId: scope.tenantId, projectId: scope.projectId };
  const ids = await planRepository.insertPlans(tx, ctx, inserts);
  await planRepository.updatePlans(tx, updates);
  await planRepository.deactivatePlans(
    tx,
    removed.map((r) => r.id),
  );
  inserts.forEach((visit, i) => {
    links.push({ ...visit, planId: ids[i] ?? null });
  });
  for (const row of removed) links.push({ ...row, planId: null });
  await deps.links.relink(
    tx,
    links.map(({ userId, outletId, date, planId }) => ({ userId, outletId, date, planId })),
  );
  // ADR-0062 п. 8: the plan and the links of visits of these days changed; nothing written — no event.
  await reportsOutbox.enqueue(tx, {
    kind: "plan_changed",
    dates: [...links.map((l) => l.date), ...updatedDates],
  });
  await pushOutbox.enqueue(tx, { kind: "sync", userIds: [...soon] });
  return { created: inserts.length, changed: updates.length, removed: removed.length };
}
