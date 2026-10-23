import { Link, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useProjectHome, useProjects } from "@/features/queries";
import { ReportChart } from "@/features/report-chart";
import { RetentionReminder } from "@/features/retention";
import { useT } from "@/i18n";
import { canManagePhotoRetention, canManageReportSettings } from "@/lib/access";
import { useApi } from "@/lib/api-context";
import {
  ATTENTION_ROWS,
  type AttentionItem,
  attentionLink,
  attentionText,
  type HomeChart,
  type HomeTile,
  homeChartData,
  type ProjectHome,
  periodText,
  sectionTiles,
  tileChange,
  tileLabel,
  tileValue,
} from "@/lib/home";
import { LoadState, PageTitle } from "./app-layout";

const ARROWS = { up: "▲", down: "▼", same: "■" } as const;

/**
 * The home page of a project (task 5.10, RFC-5 «Главная страница проекта», В5, ADR-0073): four tiles
 * of the month, visits by day and OOS by week, «Needs attention» on the right, sections of the
 * role below. Every tile, chart and row opens its report with the same filter.
 */
export function ProjectHomePage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId" });
  const project = useProjects([projectId])[0]?.data;
  const home = useProjectHome(projectId);
  const user = useApi().session.get()?.user;
  const timeZone = project?.timezone ?? "UTC";
  const t = useT().home;
  return (
    <>
      <Link to="/" className="text-sm text-muted-foreground hover:underline">
        {t.backToProjects}
      </Link>
      <PageTitle>{project?.name ?? t.project}</PageTitle>
      {project && (
        <RetentionReminder
          projectId={projectId}
          timeZone={timeZone}
          enabled={user ? canManagePhotoRetention(user, projectId) : false}
        />
      )}
      <LoadState isPending={home.isPending} error={home.error} />
      {home.data && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="grid min-w-0 gap-6">
            <section aria-label={t.thisMonth} className="grid gap-2">
              <p className="text-sm text-muted-foreground">
                {t.against(periodText(home.data.period), periodText(home.data.previous_period))}
              </p>
              <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
                {home.data.tiles.map((t) => (
                  <Tile
                    key={t.key}
                    tile={t}
                    projectId={projectId}
                    canSetUp={user ? canManageReportSettings(user, projectId) : false}
                  />
                ))}
              </div>
            </section>
            <div className="grid gap-4 xl:grid-cols-2">
              <ChartCard
                title={t.visitsByDay}
                chart={home.data.visits_by_day}
                projectId={projectId}
                grain="day"
                metric={{ type: "integer", label: t.visitsMetric }}
                kind="bar"
                timeZone={timeZone}
              />
              <ChartCard
                title={t.oosByWeek}
                chart={home.data.oos_by_week}
                projectId={projectId}
                grain="week"
                metric={{ type: "percent", label: t.oosMetric }}
                kind="line"
                timeZone={timeZone}
              />
            </div>
          </div>
          <Attention home={home.data} projectId={projectId} />
          {user && (
            <nav
              aria-label={t.sections}
              className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5 lg:col-span-2"
            >
              {sectionTiles(user, projectId).map((s) => (
                <Link
                  key={s.to}
                  to={s.to}
                  params={{ projectId }}
                  className="rounded-xl border p-4 hover:bg-muted"
                >
                  <span className="block font-medium">{s.label}</span>
                  <span className="block text-sm text-muted-foreground">{s.description}</span>
                </Link>
              ))}
            </nav>
          )}
        </div>
      )}
    </>
  );
}

function Tile({
  tile,
  projectId,
  canSetUp,
}: {
  tile: HomeTile;
  projectId: string;
  canSetUp: boolean;
}) {
  const t = useT();
  const label = tileLabel(tile.key);
  const change = tileChange(tile);
  const body = (
    <Card className="h-full gap-2 py-4">
      <CardHeader className="px-4">
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-2xl">{tileValue(tile)}</CardTitle>
      </CardHeader>
      <CardContent className="px-4 text-sm text-muted-foreground">
        {tile.state === "not_configured" ? (
          canSetUp ? (
            t.home.chooseQuestion
          ) : (
            t.home.notSetUp
          )
        ) : tile.state === "unavailable" ? (
          t.common.tryAgainLater
        ) : change ? (
          <span>
            <span aria-hidden="true">{ARROWS[change.direction]}</span> {change.text}
          </span>
        ) : (
          t.home.noComparison
        )}
      </CardContent>
    </Card>
  );
  if (tile.state === "not_configured" && canSetUp)
    return (
      <Link
        to="/projects/$projectId/settings"
        params={{ projectId }}
        aria-label={t.home.setUp(label)}
      >
        {body}
      </Link>
    );
  if (tile.report_id === null) return body;
  return (
    <Link
      to="/projects/$projectId/reports/$reportId"
      params={{ projectId, reportId: tile.report_id }}
      search={{ period: "this_month" }}
      aria-label={`${label}: ${tileValue(tile)}${change ? `, ${change.text}` : ""}`}
    >
      {body}
    </Link>
  );
}

function ChartCard({
  title,
  chart,
  projectId,
  grain,
  metric,
  kind,
  timeZone,
}: {
  title: string;
  chart: HomeChart;
  projectId: string;
  grain: "day" | "week";
  metric: { type: "integer" | "percent"; label: string };
  kind: "bar" | "line";
  timeZone: string;
}) {
  const t = useT();
  return (
    <Card className="min-w-0 gap-2 py-4">
      <CardHeader className="px-4">
        <CardTitle className="text-base">
          {chart.report_id === null ? (
            title
          ) : (
            <Link
              to="/projects/$projectId/reports/$reportId"
              params={{ projectId, reportId: chart.report_id }}
              search={{ period: "custom", from: chart.period.from, to: chart.period.to }}
              className="hover:underline"
            >
              {title}
            </Link>
          )}
        </CardTitle>
        <CardDescription>{periodText(chart.period)}</CardDescription>
      </CardHeader>
      <CardContent className="px-4">
        {chart.state === "not_configured" ? (
          <p className="text-sm text-muted-foreground">{t.home.availabilityNotChosen}</p>
        ) : chart.state === "unavailable" ? (
          <p className="text-sm text-muted-foreground">{t.common.tryAgainLater}.</p>
        ) : chart.points.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t.home.noData}</p>
        ) : (
          <ReportChart
            data={homeChartData(chart, grain, metric)}
            kind={kind}
            timeZone={timeZone}
            label={title}
          />
        )}
      </CardContent>
    </Card>
  );
}

function Attention({ home, projectId }: { home: ProjectHome; projectId: string }) {
  const t = useT().home;
  const [all, setAll] = useState(false);
  const items = home.attention.items;
  const shown = all ? items : items.slice(0, ATTENTION_ROWS);
  const now = Date.now();
  return (
    <section aria-labelledby="attention" className="grid content-start gap-2">
      <h2 id="attention" className="font-semibold">
        {t.attention}
      </h2>
      {items.length === 0 && <p className="text-sm text-muted-foreground">{t.nothing}</p>}
      {home.attention.oos_state === "unavailable" && (
        <p className="text-sm text-muted-foreground">{t.oosUnavailable}</p>
      )}
      <ul className="grid gap-2">
        {shown.map((item) => (
          <li key={itemKey(item)}>
            <AttentionRow item={item} home={home} projectId={projectId} now={now} />
          </li>
        ))}
      </ul>
      {items.length > ATTENTION_ROWS && (
        <Button variant="outline" size="sm" onClick={() => setAll(!all)}>
          {all ? t.showLess : t.showAll(items.length)}
        </Button>
      )}
    </section>
  );
}

const itemKey = (item: AttentionItem) =>
  item.kind === "no_sync"
    ? `u${item.user_id}`
    : item.kind === "task_overdue"
      ? `t${item.task_id}`
      : `p${item.product_id}`;

function AttentionRow({
  item,
  home,
  projectId,
  now,
}: {
  item: AttentionItem;
  home: ProjectHome;
  projectId: string;
  now: number;
}) {
  const { title, detail } = attentionText(item, now);
  const content = (
    <>
      <span className="block text-sm font-medium">{title}</span>
      <span className="block text-xs text-muted-foreground">{detail}</span>
    </>
  );
  const link = attentionLink(item, home);
  const className = "block rounded-md border px-3 py-2 hover:bg-muted";
  if (link === undefined) return <div className={className}>{content}</div>;
  if (link.to === "/projects/$projectId/tasks/$taskId")
    return (
      <Link to={link.to} params={{ projectId, taskId: link.taskId }} className={className}>
        {content}
      </Link>
    );
  return (
    <Link
      to={link.to}
      params={{ projectId, reportId: link.reportId }}
      search={link.search}
      className={className}
    >
      {content}
    </Link>
  );
}
