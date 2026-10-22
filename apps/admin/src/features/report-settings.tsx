// The block «Reports» of the project settings (task 5.7, В4, ADR-0066 п. 2): which question means
// availability, shelf price and promo, which SKU attribute is the recommended price; the hint of the
// last price on the phones (task 5.12, ADR-0068); staff names hidden from the client (5.11, ADR-0074).
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  useProjectSettings,
  useReportSettings,
  useUpdateProjectSettings,
  useUpdateReportSettings,
} from "@/features/queries";
import {
  REPORT_PARAM_LABELS,
  REPORT_PARAMS,
  type ReportParam,
  type ReportSettings,
} from "@/lib/reports";

type Choice = Record<ReportParam, string | null>;

const HINTS: Record<ReportParam, string> = {
  availability:
    "A Yes/No question of a per-product block: “Availability (OOS)” shows the share of “No”.",
  price: "A money question of a per-product block: “Prices” shows min, average and max.",
  rrp: "Optional. With it, “Prices” also shows the deviation from the recommended price, %.",
  promo: "A date range question: “Promo” shows outlets where the promo is on at the chosen date.",
};

const chosen = (settings: ReportSettings): Choice =>
  Object.fromEntries(REPORT_PARAMS.map((p) => [p, settings[p].key])) as Choice;

/** Candidates of a parameter; a chosen key the current template no longer has stays listed. */
function choices(settings: ReportSettings, param: ReportParam) {
  const { key, label, candidates } = settings[param];
  if (key === null || candidates.some((c) => c.key === key)) return candidates;
  return [...candidates, { key, label: `${label ?? key} (not in the current template)` }];
}

export function ReportSettingsCard({ projectId }: { projectId: string }) {
  const settings = useReportSettings(projectId);
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Reports</h2>
        </CardTitle>
        <CardDescription>
          Which questions the standard reports use. A question that is the only one of its kind is
          chosen automatically.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {settings.isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
        {settings.error && (
          <p role="alert" className="text-sm text-destructive">
            Could not load: {settings.error.message}
          </p>
        )}
        {settings.data && <ReportSettingsForm projectId={projectId} saved={settings.data} />}
        {settings.data && <StaffNamesSwitch projectId={projectId} saved={settings.data} />}
        <PriceHintSwitch projectId={projectId} />
      </CardContent>
    </Card>
  );
}

function ReportSettingsForm({ projectId, saved }: { projectId: string; saved: ReportSettings }) {
  const update = useUpdateReportSettings(projectId);
  const [choice, setChoice] = useState<Choice>(() => chosen(saved));
  const before = chosen(saved);
  const changed = REPORT_PARAMS.some((p) => choice[p] !== before[p]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    update.mutate(choice);
  };
  return (
    <form aria-label="Reports" className="grid gap-4" onSubmit={submit}>
      {REPORT_PARAMS.map((param) => {
        const options = choices(saved, param);
        const id = `report-param-${param}`;
        return (
          <div key={param} className="grid gap-1">
            <Label htmlFor={id}>{REPORT_PARAM_LABELS[param]}</Label>
            <select
              id={id}
              className="h-9 w-96 max-w-full rounded-md border bg-transparent px-2 text-sm"
              value={choice[param] ?? ""}
              onChange={(e) => setChoice({ ...choice, [param]: e.target.value || null })}
            >
              <option value="">
                {options.length === 0 ? "No fitting question" : "Not chosen"}
              </option>
              {options.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">{HINTS[param]}</p>
          </div>
        );
      })}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={!changed || update.isPending}>
          {update.isPending ? "Saving…" : "Save"}
        </Button>
        {update.isSuccess && !changed && (
          <span className="text-sm text-muted-foreground">Saved</span>
        )}
      </div>
      {update.error && (
        <p role="alert" className="text-sm text-destructive">
          Could not save: {update.error.message}
        </p>
      )}
    </form>
  );
}

/** «Hide staff names from the client» (В2): only the observer is affected. */
function StaffNamesSwitch({ projectId, saved }: { projectId: string; saved: ReportSettings }) {
  const update = useUpdateReportSettings(projectId);
  const on = saved.hide_staff_names;
  return (
    <div className="mt-6 grid gap-2 border-t pt-4">
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          role="switch"
          aria-checked={on}
          className="mt-1 size-4"
          checked={on}
          disabled={update.isPending}
          onChange={(e) => update.mutate({ hide_staff_names: e.target.checked })}
        />
        <span>
          <span className="font-medium">Hide staff names from the client</span>
          <span className="block text-muted-foreground">
            The client observer sees no Employee and Supervisor columns or filters in reports, and
            “Staff member” instead of a name on photos and visits. Times and coordinates of visits
            stay visible. Project admins and supervisors see everything as before. Off by default.
          </span>
        </span>
      </label>
      {update.error && (
        <p role="alert" className="text-sm text-destructive">
          Could not save: {update.error.message}
        </p>
      )}
    </div>
  );
}

/** «Last price hint» (5.12): a project setting, reaches the phones with the next sync. */
function PriceHintSwitch({ projectId }: { projectId: string }) {
  const settings = useProjectSettings(projectId);
  const update = useUpdateProjectSettings(projectId);
  if (!settings.data) return null;
  const on = settings.data.price_hint;
  return (
    <div className="mt-6 grid gap-2 border-t pt-4">
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          role="switch"
          aria-checked={on}
          className="mt-1 size-4"
          checked={on}
          disabled={update.isPending}
          onChange={(e) => update.mutate({ price_hint: e.target.checked })}
        />
        <span>
          <span className="font-medium">Last price hint</span>
          <span className="block text-muted-foreground">
            At a price question of a per-product block, the phone shows the last price entered at
            this outlet in the last 90 days. Reaches field workers with their next sync. Off by
            default.
          </span>
        </span>
      </label>
      {update.error && (
        <p role="alert" className="text-sm text-destructive">
          Could not save: {update.error.message}
        </p>
      )}
    </div>
  );
}
