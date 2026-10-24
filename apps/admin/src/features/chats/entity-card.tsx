// A card of a message (ADR-0100 п. 3): an outlet, visit or task of the project, named by its own
// screen's data and opening that screen. A card the user cannot read shows its kind only.
import { Link } from "@tanstack/react-router";
import { useOutlet, useTask, useVisit } from "@/features/queries";
import { useT } from "@/i18n";
import { intlLocale } from "@/i18n/format";
import { type ChatEntity, entityLabel, entityRoute } from "@/lib/chat";
import { cn } from "@/lib/utils";

/** «21 Oct 2026» of a local date `2026-10-21`. */
const formatDay = (date: string) =>
  new Intl.DateTimeFormat(intlLocale(), { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );

function useCardText(projectId: string, entity: ChatEntity): string | undefined {
  const t = useT().chats;
  // Each hook asks only for its own kind; the others stay idle.
  const task = useTaskIf(projectId, entity);
  const visit = useVisitIf(projectId, entity);
  const outlet = useOutletIf(projectId, entity);
  if (task) return task.description;
  if (visit) return t.visitAt(visit.outlet.name, formatDay(visit.local_date));
  if (outlet) return outlet.name;
  return undefined;
}

const useTaskIf = (projectId: string, e: ChatEntity) =>
  useTask(projectId, e.kind === "task" ? e.id : "", { enabled: e.kind === "task" }).data;
const useVisitIf = (projectId: string, e: ChatEntity) =>
  useVisit(projectId, e.kind === "visit" ? e.id : "", { enabled: e.kind === "visit" }).data;
const useOutletIf = (projectId: string, e: ChatEntity) =>
  useOutlet(projectId, e.kind === "outlet" ? e.id : "", { enabled: e.kind === "outlet" }).data;

export function EntityCard({
  projectId,
  entity,
  className,
}: {
  projectId: string;
  entity: ChatEntity;
  className?: string;
}) {
  const t = useT().chats;
  const text = useCardText(projectId, entity);
  const route = entityRoute(entity);
  return (
    <Link
      to={route.to}
      params={{ projectId, ...route.params }}
      className={cn(
        "grid rounded-md border bg-card px-3 py-2 text-card-foreground no-underline hover:bg-accent",
        className,
      )}
    >
      <span className="text-xs text-muted-foreground">{entityLabel(entity)}</span>
      <span className="line-clamp-2 font-medium">{text ?? t.openCard}</span>
    </Link>
  );
}
