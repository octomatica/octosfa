import type { components } from "@sfa/api-client";
import { useParams } from "@tanstack/react-router";
import { useId, useMemo, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { AddIcon, EditIcon, NoMatchIcon, PlanIcon } from "@/components/icons";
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
import { FileImport } from "@/features/file-import";
import { PAGE_SIZE, Pager } from "@/features/list-controls";
import {
  OutletPicker,
  PlanRuleForm,
  selectClass,
  type TemplateChoice,
} from "@/features/plan-rule-form";
import {
  useConfigVersionDocuments,
  useConfigVersions,
  useCreatePlanRule,
  useFieldWorkers,
  useImportPlanRules,
  usePlanDay,
  usePlanRules,
  useProjects,
  useUpdatePlanRule,
} from "@/features/queries";
import { useT } from "@/i18n";
import { Rich } from "@/i18n/rich";
import { errorText } from "@/lib/errors";
import {
  createRuleRequest,
  daysText,
  localDate,
  type PlanOutlet,
  periodText,
  ruleFormErrors,
  updateRuleRequest,
} from "@/lib/plan";
import { PLAN_TEMPLATE } from "@/lib/plan-file";
import { LoadState, PageTitle } from "./app-layout";

type PlanRule = components["schemas"]["PlanRule"];
type FieldWorker = components["schemas"]["FieldWorker"];

/** The templates of the current published version: what a rule may name (ADR-0039 п. 3). */
function useTemplateChoices(projectId: string): TemplateChoice[] {
  const versions = useConfigVersions(projectId);
  const current = versions.data?.current_version;
  const [document] = useConfigVersionDocuments(projectId, current ? [current] : []);
  return useMemo(() => {
    const templates = document?.data?.templates;
    if (!Array.isArray(templates)) return [];
    return templates.flatMap((t: unknown) => {
      const { key, title } = (t ?? {}) as { key?: unknown; title?: unknown };
      if (typeof key !== "string") return [];
      return [{ key, title: typeof title === "string" && title ? title : key }];
    });
  }, [document?.data]);
}

/**
 * Platform admin, Project admin: the visit plan of a project (task 3.2, ADR-0039) — planned visits
 * of a day, the rules with filters, a rule form (new and edit), deactivation and the rules file.
 */
export function VisitPlanPage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId/plan" });
  const project = useProjects([projectId])[0]?.data;
  const workers = useFieldWorkers(projectId);
  const templates = useTemplateChoices(projectId);
  const timezone = project?.timezone;
  const today = useMemo(() => localDate(new Date(), timezone), [timezone]);
  const [editing, setEditing] = useState<"new" | PlanRule | undefined>();
  const [notice, setNotice] = useState<{ error: boolean; text: string } | undefined>();
  const create = useCreatePlanRule(projectId);
  const update = useUpdatePlanRule(projectId);
  const titles = useMemo(() => new Map(templates.map((t) => [t.key, t.title])), [templates]);
  const t = useT().plan;

  const edit = (rule: "new" | PlanRule) => {
    setNotice(undefined);
    setEditing(rule);
  };

  async function setActive(rule: PlanRule, active: boolean) {
    setNotice(undefined);
    try {
      await update.mutateAsync({ ruleId: rule.id, body: { active } });
      setNotice({
        error: false,
        text: active
          ? t.activated(rule.outlet.external_code)
          : t.deactivated(rule.outlet.external_code),
      });
    } catch (err) {
      setNotice({ error: true, text: errorText(err) });
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <PageTitle>{t.title(project?.name)}</PageTitle>
        <Button size="sm" onClick={() => edit("new")} disabled={editing === "new"}>
          <AddIcon className="size-4" />
          {t.newRule}
        </Button>
      </div>
      {editing && (
        <PlanRuleForm
          key={`${editing === "new" ? "new" : editing.id} ${today}`}
          projectId={projectId}
          {...(editing === "new" ? {} : { rule: editing })}
          today={today}
          workers={workers.data ?? []}
          templates={templates}
          onCancel={() => setEditing(undefined)}
          onSubmit={async (values) => {
            try {
              if (editing === "new") await create.mutateAsync(createRuleRequest(values));
              else
                await update.mutateAsync({ ruleId: editing.id, body: updateRuleRequest(values) });
              setEditing(undefined);
              setNotice({
                error: false,
                text: editing === "new" ? t.created : t.saved,
              });
              return undefined;
            } catch (err) {
              return ruleFormErrors(err, values.kind);
            }
          }}
        />
      )}
      {notice && (
        <p
          role={notice.error ? "alert" : "status"}
          className={notice.error ? "text-sm text-destructive" : "text-sm"}
        >
          {notice.text}
        </p>
      )}
      <PlanDaySection
        // The project's today replaces the browser's once the project has loaded.
        key={today}
        projectId={projectId}
        today={today}
        workers={workers.data ?? []}
        titles={titles}
      />
      <RulesSection
        projectId={projectId}
        workers={workers.data ?? []}
        titles={titles}
        onEdit={edit}
        onActive={(rule, active) => void setActive(rule, active)}
        busy={update.isPending}
      />
      <ImportCard projectId={projectId} />
    </>
  );
}

/** «No visit form»: the rule names a template the current version does not have (ADR-0039 п. 3). */
function TemplateCell({
  templateKey,
  missing,
  titles,
}: {
  templateKey: string | null;
  missing: boolean;
  titles: ReadonlyMap<string, string>;
}) {
  const t = useT().plan;
  if (templateKey === null) return <span className="text-muted-foreground">{t.anyApplicable}</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {titles.get(templateKey) ?? templateKey}
      {missing && (
        <span className="rounded-md border border-destructive px-1.5 py-0.5 text-xs text-destructive">
          {t.noVisitForm}
        </span>
      )}
    </span>
  );
}

function WorkerSelect({
  workers,
  value,
  onChange,
}: {
  workers: FieldWorker[];
  value: string;
  onChange: (userId: string) => void;
}) {
  const id = useId();
  const t = useT().plan;
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{t.employee}</Label>
      <select
        id={id}
        className={selectClass}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{t.allEmployees}</option>
        {workers.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </select>
    </div>
  );
}

const orderText = (position: number | null) => (position === null ? "—" : String(position));

function PlanDaySection({
  projectId,
  today,
  workers,
  titles,
}: {
  projectId: string;
  today: string;
  workers: FieldWorker[];
  titles: ReadonlyMap<string, string>;
}) {
  const headingId = useId();
  const dateId = useId();
  const [date, setDate] = useState(today);
  const [userId, setUserId] = useState("");
  const plan = usePlanDay(projectId, date, userId);
  const visits = plan.data?.visits ?? [];
  const t = useT().plan;
  return (
    <section aria-labelledby={headingId} className="grid gap-4">
      <h2 id={headingId} className="text-xl font-semibold">
        {t.planForDay}
      </h2>
      <div className="grid max-w-xl gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor={dateId}>{t.date}</Label>
          <Input id={dateId} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <WorkerSelect workers={workers} value={userId} onChange={setUserId} />
      </div>
      {plan.data?.preview && <p className="text-sm text-muted-foreground">{t.preview}</p>}
      <LoadState isPending={plan.isPending && date !== ""} error={plan.error} />
      {plan.data && visits.length === 0 && (
        <p className="text-sm text-muted-foreground">{t.noVisits}</p>
      )}
      {visits.length > 0 && (
        <Table aria-label={t.plannedVisits}>
          <TableHeader>
            <TableRow>
              <TableHead>{t.employee}</TableHead>
              <TableHead>{t.order}</TableHead>
              <TableHead>{t.outlet}</TableHead>
              <TableHead>{t.address}</TableHead>
              <TableHead>{t.template}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visits.map((v) => (
              <TableRow key={v.id ?? `${v.rule_id}:${v.outlet.id}`}>
                <TableCell>{v.user.name}</TableCell>
                <TableCell>{orderText(v.position)}</TableCell>
                <TableCell>
                  <span className="font-medium">{v.outlet.external_code}</span> · {v.outlet.name}
                </TableCell>
                <TableCell>
                  {[v.outlet.address, v.outlet.city].filter(Boolean).join(", ")}
                </TableCell>
                <TableCell>
                  <TemplateCell
                    templateKey={v.template_key}
                    missing={v.template_missing}
                    titles={titles}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}

function RulesSection({
  projectId,
  workers,
  titles,
  onEdit,
  onActive,
  busy,
}: {
  projectId: string;
  workers: FieldWorker[];
  titles: ReadonlyMap<string, string>;
  onEdit: (rule: PlanRule) => void;
  onActive: (rule: PlanRule, active: boolean) => void;
  busy: boolean;
}) {
  const headingId = useId();
  const [userId, setUserId] = useState("");
  const [outlet, setOutlet] = useState<PlanOutlet | null>(null);
  const [withInactive, setWithInactive] = useState(false);
  const [offset, setOffset] = useState(0);
  const rules = usePlanRules(projectId, {
    userId,
    outletId: outlet?.id ?? "",
    withInactive,
    offset,
    limit: PAGE_SIZE,
  });
  const page = rules.data?.rules ?? [];
  const total = rules.data?.total ?? 0;
  const filtered = userId !== "" || outlet !== null;
  const t = useT().plan;

  return (
    <section aria-labelledby={headingId} className="grid gap-4">
      <h2 id={headingId} className="text-xl font-semibold">
        {t.rules}
      </h2>
      <div className="grid gap-4 sm:grid-cols-3 sm:items-end">
        <WorkerSelect
          workers={workers}
          value={userId}
          onChange={(value) => {
            setUserId(value);
            setOffset(0);
          }}
        />
        <div className="grid gap-1.5">
          <span className="text-sm font-medium">{t.outlet}</span>
          <OutletPicker
            projectId={projectId}
            label={t.outlet}
            empty={t.allOutlets}
            value={outlet}
            onChange={(value) => {
              setOutlet(value);
              setOffset(0);
            }}
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={withInactive}
            onChange={(e) => {
              setWithInactive(e.target.checked);
              setOffset(0);
            }}
          />
          {t.showDeactivated}
        </label>
      </div>

      <LoadState isPending={rules.isPending} error={rules.error} />
      {rules.data && total === 0 && (
        <EmptyState icon={filtered ? NoMatchIcon : PlanIcon}>
          {filtered ? t.noMatch : t.none}
        </EmptyState>
      )}
      {page.length > 0 && (
        <Table aria-label={t.rules}>
          <TableHeader>
            <TableRow>
              <TableHead>{t.employee}</TableHead>
              <TableHead>{t.outlet}</TableHead>
              <TableHead>{t.days}</TableHead>
              <TableHead>{t.valid}</TableHead>
              <TableHead>{t.template}</TableHead>
              <TableHead>{t.order}</TableHead>
              <TableHead>{t.status}</TableHead>
              <TableHead>
                <span className="sr-only">{t.actions}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.map((r) => (
              <TableRow key={r.id}>
                <TableCell>{r.user.name}</TableCell>
                <TableCell>
                  <span className="font-medium">{r.outlet.external_code}</span> · {r.outlet.name}
                </TableCell>
                <TableCell>{daysText(r)}</TableCell>
                <TableCell>{periodText(r)}</TableCell>
                <TableCell>
                  <TemplateCell
                    templateKey={r.template_key}
                    missing={r.template_missing}
                    titles={titles}
                  />
                </TableCell>
                <TableCell>{orderText(r.position)}</TableCell>
                <TableCell>{r.active ? t.active : t.inactive}</TableCell>
                <TableCell className="space-x-2 whitespace-nowrap">
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={t.editOf(r.outlet.external_code)}
                    onClick={() => onEdit(r)}
                  >
                    <EditIcon className="size-4" />
                    {t.edit}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    aria-label={(r.active ? t.deactivateOf : t.activateOf)(r.outlet.external_code)}
                    onClick={() => onActive(r, !r.active)}
                  >
                    {r.active ? t.deactivate : t.activate}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pager offset={offset} total={total} onChange={setOffset} />
    </section>
  );
}

function ImportCard({ projectId }: { projectId: string }) {
  const importRules = useImportPlanRules(projectId);
  const t = useT().plan;
  return (
    <FileImport
      title={t.importTitle}
      label={t.fileLabel}
      upload={(file) => importRules.mutateAsync(file)}
      pending={importRules.isPending}
      counts={(r) => t.importCounts(r.created, r.deactivated, r.unchanged)}
      template={PLAN_TEMPLATE}
    >
      <Rich
        text={t.importHelp}
        values={{
          user_email: <code>user_email</code>,
          outlet_code: <code>outlet_code</code>,
          weekdays: <code>weekdays</code>,
          date: <code>date</code>,
        }}
      />
    </FileImport>
  );
}
