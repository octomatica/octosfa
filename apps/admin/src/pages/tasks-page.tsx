import { Link, useParams } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SEARCH_DELAY_MS, useDebounced } from "@/features/list-controls";
import {
  type TaskQuery,
  useProjects,
  useTaskAssignees,
  useTaskOutlets,
  useTasks,
} from "@/features/queries";
import {
  type AdminTask,
  outletText,
  personText,
  TASK_STATUS_LABELS,
  TASK_STATUSES,
} from "@/lib/tasks";
import { dateText } from "@/lib/visit-format";
import { LoadState, PageTitle } from "./app-layout";

const SELECT = "h-9 rounded-md border bg-transparent px-2 text-sm";

const EMPTY: TaskQuery = { status: "", assigneeId: "", outletId: "", dueFrom: "", dueTo: "" };

/** Overdue in amber, done in green: what the admin looks at first. */
const STATUS_CLASS: Partial<Record<AdminTask["status"], string>> = {
  expired: "text-amber-700 dark:text-amber-400",
  done: "text-green-700 dark:text-green-400",
  cancelled: "text-muted-foreground",
};

/**
 * Tasks of a project (task 4.9, В2, В3, S4-6): latest due date first, filters by status (overdue —
 * an open task after its due date), assignee, outlet and due date. Platform admin and the Project
 * admin see every task, a supervisor — the tasks they set and those of their team (the API narrows
 * the rows and the assignee filter).
 */
export function TasksPage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId/tasks" });
  const project = useProjects([projectId])[0]?.data;
  const [q, setQ] = useState<TaskQuery>(EMPTY);
  const [findOutlet, setFindOutlet] = useState("");
  const outletSearch = useDebounced(findOutlet, SEARCH_DELAY_MS);
  const outlets = useTaskOutlets(projectId, { search: outletSearch });
  const assignees = useTaskAssignees(projectId);
  const tasks = useTasks(projectId, q);
  const rows = useMemo(() => tasks.data?.pages.flatMap((p) => p.tasks) ?? [], [tasks.data]);
  const set = <K extends keyof TaskQuery>(key: K, value: TaskQuery[K]) =>
    setQ((v) => ({ ...v, [key]: value }));
  const filtered = Object.values(q).some(Boolean);
  const badRange = q.dueFrom !== "" && q.dueTo !== "" && q.dueTo < q.dueFrom;

  return (
    <>
      <Link to="/" className="text-sm text-muted-foreground hover:underline">
        ← Projects
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>Tasks{project ? `: ${project.name}` : ""}</PageTitle>
        <Button asChild>
          <Link to="/projects/$projectId/tasks/new" params={{ projectId }}>
            New task
          </Link>
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Tasks reach the employee's phone with the next sync and show at the top of the visit to
        their outlet.
      </p>

      <div className="flex flex-wrap items-end gap-4">
        <div className="grid gap-1">
          <Label htmlFor="tasks-status">Status</Label>
          <select
            id="tasks-status"
            className={SELECT}
            value={q.status}
            onChange={(e) => set("status", e.target.value as TaskQuery["status"])}
          >
            <option value="">Any status</option>
            {TASK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {TASK_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="tasks-assignee">Assignee</Label>
          <select
            id="tasks-assignee"
            className={SELECT}
            value={q.assigneeId}
            onChange={(e) => set("assigneeId", e.target.value)}
          >
            <option value="">Everyone</option>
            {assignees.data?.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="tasks-outlet">Outlet</Label>
          <div className="flex gap-2">
            <Input
              type="search"
              aria-label="Search outlets"
              placeholder="Find an outlet"
              className="h-9 w-40"
              value={findOutlet}
              onChange={(e) => setFindOutlet(e.target.value)}
            />
            <select
              id="tasks-outlet"
              className={SELECT}
              value={q.outletId}
              onChange={(e) => set("outletId", e.target.value)}
            >
              <option value="">All outlets</option>
              {/* The chosen outlet stays a choice while the search shows others. */}
              {q.outletId && !outlets.data?.some((o) => o.id === q.outletId) && (
                <option value={q.outletId}>
                  {rows.find((r) => r.outlet.id === q.outletId)?.outlet.name ?? "Chosen outlet"}
                </option>
              )}
              {outlets.data?.map((o) => (
                <option key={o.id} value={o.id}>
                  {outletText(o)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="tasks-from">Due from</Label>
          <Input
            id="tasks-from"
            type="date"
            className="h-9"
            value={q.dueFrom}
            onChange={(e) => set("dueFrom", e.target.value)}
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="tasks-to">Due to</Label>
          <Input
            id="tasks-to"
            type="date"
            className="h-9"
            value={q.dueTo}
            aria-invalid={badRange ? true : undefined}
            onChange={(e) => set("dueTo", e.target.value)}
          />
        </div>
        {filtered && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setQ(EMPTY);
              setFindOutlet("");
            }}
          >
            Clear filters
          </Button>
        )}
      </div>
      {badRange && (
        <p role="alert" className="text-sm text-destructive">
          «Due to» is before «Due from».
        </p>
      )}

      {!badRange && <LoadState isPending={tasks.isPending} error={tasks.error} />}
      {tasks.data && rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {filtered ? "No tasks match the filters." : "No tasks yet."}
        </p>
      )}
      {rows.length > 0 && (
        <section aria-label="Tasks" className="grid gap-3">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Due</TableHead>
                <TableHead>Outlet</TableHead>
                <TableHead>Assignee</TableHead>
                <TableHead>Task</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Set by</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="whitespace-nowrap">{dateText(t.due_date)}</TableCell>
                  <TableCell>{outletText(t.outlet)}</TableCell>
                  <TableCell>{personText(t.assignee)}</TableCell>
                  <TableCell className="max-w-sm whitespace-normal">
                    <Link
                      to="/projects/$projectId/tasks/$taskId"
                      params={{ projectId, taskId: t.id }}
                      className="line-clamp-2 underline"
                    >
                      {t.description}
                    </Link>
                  </TableCell>
                  <TableCell className={STATUS_CLASS[t.status]}>
                    {TASK_STATUS_LABELS[t.status]}
                    {t.photo_required ? " · photo" : ""}
                  </TableCell>
                  <TableCell>{personText(t.author)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex items-center gap-3 text-sm">
            <span>
              {rows.length} task{rows.length === 1 ? "" : "s"}
              {tasks.hasNextPage ? " shown" : ""}
            </span>
            {tasks.hasNextPage && (
              <Button
                size="sm"
                variant="outline"
                disabled={tasks.isFetchingNextPage}
                onClick={() => void tasks.fetchNextPage()}
              >
                {tasks.isFetchingNextPage ? "Loading…" : "Load more"}
              </Button>
            )}
          </div>
        </section>
      )}
    </>
  );
}
