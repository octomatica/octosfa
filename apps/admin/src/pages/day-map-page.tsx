import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { DayMapIcon, NextIcon, PreviousIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MARK, PointMap } from "@/features/point-map";
import {
  useLocationDay,
  useLocationSettings,
  useProjects,
  useVisitAuthors,
  useVisits,
} from "@/features/queries";
import { useT } from "@/i18n";
import { intlLocale } from "@/i18n/format";
import { canManagePlan } from "@/lib/access";
import { useApi } from "@/lib/api-context";
import { MAP_TILES, type MapTiles } from "@/lib/config";
import { daySummary, dayText, LEGEND, logDisabled, pointRows, todayIn } from "@/lib/day-map";
import { addDays } from "@/lib/photo-report";
import { cn } from "@/lib/utils";
import { LoadState, PageTitle } from "./app-layout";

const SELECT = "h-9 rounded-md border bg-transparent px-2 text-sm";

/**
 * Project admin, supervisor: «Day map» (task L.6, ADR-0124 п. 12, scenarios G-1, G-5, G-6) — points
 * of the location log of a staff member on a day of the project, on a map without lines and in a
 * list by time; a row picks its mark and the mark its row. The person and the day are in the
 * address. `tiles` — the base map of the build (tests pass none).
 */
export function DayMapPage({ tiles = MAP_TILES }: { tiles?: MapTiles | undefined } = {}) {
  const { projectId } = useParams({ from: "/app/projects/$projectId/day-map" });
  const search = useSearch({ from: "/app/projects/$projectId/day-map" });
  const navigate = useNavigate({ from: "/projects/$projectId/day-map" });
  const project = useProjects([projectId])[0]?.data;
  const user = useApi().session.get()?.user;
  const admin = user !== undefined && canManagePlan(user, projectId);
  const authors = useVisitAuthors(projectId);
  const userId = search.user ?? "";
  const date = search.date ?? (project ? todayIn(project.timezone) : "");
  const day = useLocationDay(projectId, userId, date);
  // Visits around the day name the outlet of a point: the outlet's date can differ from the project's.
  // The first page (50) covers a day ±1 of one person; a point beyond it just has no outlet.
  const visits = useVisits(
    projectId,
    {
      from: date ? addDays(date, -1) : "",
      to: date ? addDays(date, 1) : "",
      userId,
      status: "",
      plan: "",
    },
    day.data?.points.some((p) => p.visit_id !== null) ?? false,
  );
  const settings = useLocationSettings(projectId, admin);
  const rows = useMemo(
    () => (day.data ? pointRows(day.data, visits.data?.pages.flatMap((p) => p.visits) ?? []) : []),
    [day.data, visits.data],
  );
  const [selected, setSelected] = useState<string | undefined>();
  const list = useRef<HTMLOListElement>(null);
  // A new person or day starts with nothing chosen.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on the person and the day
  useEffect(() => setSelected(undefined), [userId, date]);
  const texts = useT();
  const m = texts.dayMap;

  /** A new person (empty — none) or day in the address; the other one stays. */
  const go = (next: { user: string } | { date: string }) =>
    void navigate({
      search: (prev) => {
        const person = "user" in next ? next.user : prev.user;
        const day = "date" in next ? next.date : prev.date;
        return { ...(person ? { user: person } : {}), ...(day ? { date: day } : {}) };
      },
      replace: true,
    });
  const pick = (id: string) => {
    setSelected(id);
    list.current?.querySelector(`[data-point="${id}"]`)?.scrollIntoView?.({ block: "nearest" });
  };

  return (
    <>
      <div className="grid gap-1">
        <PageTitle>{m.title(project?.name)}</PageTitle>
        <p className="text-sm text-muted-foreground">{m.help}</p>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div className="grid gap-1">
          <Label htmlFor="day-map-employee">{m.employee}</Label>
          <select
            id="day-map-employee"
            className={`${SELECT} min-w-60`}
            value={userId}
            onChange={(e) => go({ user: e.target.value })}
          >
            <option value="">{m.choose}</option>
            {authors.data?.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="day-map-date">{m.day}</Label>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              className="h-9 px-2"
              aria-label={m.previousDay}
              title={m.previousDay}
              disabled={!date}
              onClick={() => go({ date: addDays(date, -1) })}
            >
              <PreviousIcon className="size-4" />
            </Button>
            <Input
              id="day-map-date"
              type="date"
              className="w-40"
              value={date}
              onChange={(e) => e.target.value && go({ date: e.target.value })}
            />
            <Button
              variant="outline"
              size="sm"
              className="h-9 px-2"
              aria-label={m.nextDay}
              title={m.nextDay}
              disabled={!date}
              onClick={() => go({ date: addDays(date, 1) })}
            >
              <NextIcon className="size-4" />
            </Button>
          </div>
        </div>
        {date && (
          <p className="pb-2 text-sm text-muted-foreground">{dayText(date, intlLocale())}</p>
        )}
        <ul
          aria-label={m.legend}
          className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1 pb-2 text-xs"
        >
          {LEGEND.map((kind) => (
            <li key={kind} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={cn(MARK[kind], "size-4 border")} />
              {m.kinds[kind]}
            </li>
          ))}
        </ul>
      </div>

      {userId === "" ? (
        <EmptyState icon={DayMapIcon}>{m.pickEmployee}</EmptyState>
      ) : logDisabled(day.error) ? (
        <div role="alert" className="grid gap-2 rounded-lg border p-4 text-sm">
          <p>{m.off}</p>
          {admin && (
            <Link
              to="/projects/$projectId/settings"
              params={{ projectId }}
              hash="location-log"
              className="text-link underline"
            >
              {m.offSettings}
            </Link>
          )}
        </div>
      ) : (
        <>
          <LoadState isPending={day.isPending} error={day.error} />
          {day.data && (
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
              <div className="h-[28rem] lg:h-[max(28rem,calc(100svh-20rem))]">
                <PointMap rows={rows} selected={selected} onSelect={pick} tiles={tiles} />
              </div>
              <section
                aria-label={m.list}
                className="grid lg:max-h-[max(28rem,calc(100svh-20rem))] min-h-0 grid-rows-[auto_minmax(0,1fr)_auto] rounded-lg border"
              >
                <div className="grid gap-1 border-b px-4 py-3">
                  <p className="font-semibold">{daySummary(rows)}</p>
                  <p className="text-xs text-muted-foreground">{m.times}</p>
                  {day.data.truncated && (
                    <p className="text-xs text-warning">{m.truncated(rows.length)}</p>
                  )}
                </div>
                {rows.length === 0 ? (
                  <p className="px-4 py-6 text-sm text-muted-foreground">{m.empty}</p>
                ) : (
                  <ol ref={list} className="overflow-y-auto">
                    {rows.map((r) => (
                      <li
                        key={r.id}
                        data-point={r.id}
                        className={
                          r.id === selected
                            ? "grid gap-1 border-b bg-accent px-4 py-3 text-accent-foreground"
                            : "grid gap-1 border-b px-4 py-3"
                        }
                      >
                        <button
                          type="button"
                          aria-pressed={r.id === selected}
                          className="flex items-start gap-3 text-left"
                          onClick={() => setSelected(r.id)}
                        >
                          <span aria-hidden="true" className={MARK[r.kind]}>
                            {r.n}
                          </span>
                          <span className="grid min-w-0 gap-0.5">
                            <span className="text-sm font-semibold">
                              {r.time} · {r.source}
                            </span>
                            {r.place && <span className="truncate text-sm">{r.place}</span>}
                            <span
                              className={
                                r.low ? "text-xs text-warning" : "text-xs text-muted-foreground"
                              }
                            >
                              {m.accuracy(r.accuracy)}
                              {r.low && ` · ${m.low}`}
                            </span>
                          </span>
                        </button>
                        {r.visitId && (
                          <Link
                            to="/projects/$projectId/visits/$visitId"
                            params={{ projectId, visitId: r.visitId }}
                            className="ml-10 text-sm text-link underline"
                          >
                            {m.openVisit}
                          </Link>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
                {settings.data && (
                  <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                    {m.kept(settings.data.retention_days)}{" "}
                    <Link
                      to="/projects/$projectId/settings"
                      params={{ projectId }}
                      hash="location-log"
                      className="text-link underline"
                    >
                      {m.offSettings}
                    </Link>
                  </p>
                )}
              </section>
            </div>
          )}
        </>
      )}
    </>
  );
}
