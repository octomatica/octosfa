import { Link, useParams } from "@tanstack/react-router";
import { type ComponentType, useMemo, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import {
  AddIcon,
  CancelledIcon,
  ClearFiltersIcon,
  DoneIcon,
  NoMatchIcon,
  OpenIcon,
  OverdueIcon,
  TasksIcon,
} from "@/components/icons";
import { SearchInput } from "@/components/search-input";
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
import { useT } from "@/i18n";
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

/** Overdue in the warning color, done in the success color: what the admin looks at first. */
const STATUS_CLASS: Partial<Record<AdminTask["status"], string>> = {
  expired: "text-warning",
  done: "text-success",
  cancelled: "text-muted-foreground",
};

const STATUS_ICON: Record<AdminTask["status"], ComponentType<{ className?: string }>> = {
  open: OpenIcon,
  expired: OverdueIcon,
  done: DoneIcon,
  cancelled: CancelledIcon,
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
  const texts = useT();
  const m = texts.tasks;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>{m.title(project?.name)}</PageTitle>
        <Button asChild>
          <Link to="/projects/$projectId/tasks/new" params={{ projectId }}>
            <AddIcon className="size-4" />
            {m.newTask}
          </Link>
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{m.help}</p>

      <div className="flex flex-wrap items-end gap-4">
        <div className="grid gap-1">
          <Label htmlFor="tasks-status">{m.status}</Label>
          <select
            id="tasks-status"
            className={SELECT}
            value={q.status}
            onChange={(e) => set("status", e.target.value as TaskQuery["status"])}
          >
            <option value="">{m.anyStatus}</option>
            {TASK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {TASK_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="tasks-assignee">{m.assignee}</Label>
          <select
            id="tasks-assignee"
            className={SELECT}
            value={q.assigneeId}
            onChange={(e) => set("assigneeId", e.target.value)}
          >
            <option value="">{m.everyone}</option>
            {assignees.data?.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="tasks-outlet">{m.outlet}</Label>
          <div className="flex gap-2">
            <SearchInput
              aria-label={m.searchOutlets}
              placeholder={m.findOutlet}
              className="w-40"
              value={findOutlet}
              onChange={(e) => setFindOutlet(e.target.value)}
            />
            <select
              id="tasks-outlet"
              className={SELECT}
              value={q.outletId}
              onChange={(e) => set("outletId", e.target.value)}
            >
              <option value="">{m.allOutlets}</option>
              {/* The chosen outlet stays a choice while the search shows others. */}
              {q.outletId && !outlets.data?.some((o) => o.id === q.outletId) && (
                <option value={q.outletId}>
                  {rows.find((r) => r.outlet.id === q.outletId)?.outlet.name ?? m.chosenOutlet}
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
          <Label htmlFor="tasks-from">{m.dueFrom}</Label>
          <Input
            id="tasks-from"
            type="date"
            className="h-9"
            value={q.dueFrom}
            onChange={(e) => set("dueFrom", e.target.value)}
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="tasks-to">{m.dueTo}</Label>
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
            <ClearFiltersIcon className="size-4" />
            {m.clearFilters}
          </Button>
        )}
      </div>
      {badRange && (
        <p role="alert" className="text-sm text-destructive">
          {m.badRange}
        </p>
      )}

      {!badRange && <LoadState isPending={tasks.isPending} error={tasks.error} />}
      {tasks.data && rows.length === 0 && (
        <EmptyState icon={filtered ? NoMatchIcon : TasksIcon}>
          {filtered ? m.noMatch : m.none}
        </EmptyState>
      )}
      {rows.length > 0 && (
        <section aria-label={m.table} className="grid gap-3">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{m.due}</TableHead>
                <TableHead>{m.outlet}</TableHead>
                <TableHead>{m.assignee}</TableHead>
                <TableHead>{m.task}</TableHead>
                <TableHead>{m.status}</TableHead>
                <TableHead>{m.setBy}</TableHead>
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
                    <span className="inline-flex items-center gap-1.5">
                      <StatusIcon status={t.status} />
                      {TASK_STATUS_LABELS[t.status]}
                      {t.photo_required ? m.photoMark : ""}
                    </span>
                  </TableCell>
                  <TableCell>{personText(t.author)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex items-center gap-3 text-sm">
            <span>{m.count(rows.length, tasks.hasNextPage)}</span>
            {tasks.hasNextPage && (
              <Button
                size="sm"
                variant="outline"
                disabled={tasks.isFetchingNextPage}
                onClick={() => void tasks.fetchNextPage()}
              >
                {tasks.isFetchingNextPage ? texts.common.loading : m.loadMore}
              </Button>
            )}
          </div>
        </section>
      )}
    </>
  );
}

function StatusIcon({ status }: { status: AdminTask["status"] }) {
  const Icon = STATUS_ICON[status];
  return <Icon className="size-4 shrink-0" />;
}
