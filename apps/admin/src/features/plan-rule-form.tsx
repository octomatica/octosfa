// The rule form of the visit plan (task 3.2, ADR-0039) and the outlet picker it shares with the
// rule filter: a server search of the outlets with a pause, the chosen outlet stays in the list.
import type { components } from "@sfa/api-client";
import { type FormEvent, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  CYCLE_WEEKS_MAX,
  type PlanOutlet,
  type PlanRuleFormErrors,
  type PlanRuleFormValues,
  POSITION_MAX,
  ruleFormValues,
  validateRuleForm,
  WEEKDAYS,
} from "@/lib/plan";
import { Field, FormError } from "./field";
import { SEARCH_DELAY_MS, useDebounced } from "./list-controls";
import { useOutlets } from "./queries";

type PlanRule = components["schemas"]["PlanRule"];
type FieldWorker = components["schemas"]["FieldWorker"];

/** Outlets offered at a time; the search finds the others. */
export const OUTLET_CHOICES = 20;

export const selectClass = "h-9 w-full rounded-md border bg-transparent px-2 text-sm";

/** A template of the current version to choose for a rule. */
export interface TemplateChoice {
  key: string;
  title: string;
}

/** Search box and a select of the outlets it found. */
export function OutletPicker({
  projectId,
  label,
  empty,
  value,
  onChange,
  invalid,
}: {
  projectId: string;
  /** Accessible name of the select; the search box is «Search … ». */
  label: string;
  /** The option of no outlet. */
  empty: string;
  value: PlanOutlet | null;
  onChange: (outlet: PlanOutlet | null) => void;
  invalid?: boolean;
}) {
  const [find, setFind] = useState("");
  const search = useDebounced(find, SEARCH_DELAY_MS);
  const found = useOutlets(projectId, {
    search,
    unassigned: false,
    offset: 0,
    limit: OUTLET_CHOICES,
  });
  const outlets: PlanOutlet[] = found.data?.outlets ?? [];
  const shown = value && !outlets.some((o) => o.id === value.id) ? [value, ...outlets] : outlets;
  const more = (found.data?.total ?? 0) > outlets.length;
  return (
    <div className="grid gap-1.5">
      <Input
        type="search"
        aria-label={`Search ${label.toLowerCase()}`}
        placeholder="Find by code, name, address or city"
        value={find}
        onChange={(e) => setFind(e.target.value)}
      />
      <select
        aria-label={label}
        aria-invalid={invalid ? true : undefined}
        className={selectClass}
        value={value?.id ?? ""}
        onChange={(e) => onChange(shown.find((o) => o.id === e.target.value) ?? null)}
      >
        <option value="">{empty}</option>
        {shown.map((o) => (
          <option key={o.id} value={o.id}>
            {o.external_code} · {o.name}
          </option>
        ))}
      </select>
      {more && (
        <p className="text-xs text-muted-foreground">
          First {outlets.length} of {found.data?.total}: search to find others.
        </p>
      )}
    </div>
  );
}

function FieldError({ id, error }: { id: string; error: string | undefined }) {
  return error ? (
    <p id={id} className="text-sm text-destructive">
      {error}
    </p>
  ) : null;
}

/**
 * A new rule (`rule` absent) or the change of one: employee and outlet (only read on a change),
 * repeating days with a cycle and validity or one visit on a date, the template of the current
 * version or any applicable one, the order in the day. `onSubmit` returns the errors of a refused
 * request.
 */
export function PlanRuleForm({
  projectId,
  rule,
  today,
  workers,
  templates,
  onSubmit,
  onCancel,
}: {
  projectId: string;
  rule?: PlanRule;
  today: string;
  workers: FieldWorker[];
  templates: TemplateChoice[];
  onSubmit: (values: PlanRuleFormValues) => Promise<PlanRuleFormErrors | undefined>;
  onCancel: () => void;
}) {
  const id = useId();
  const [values, setValues] = useState(() => ruleFormValues(today, rule));
  const [errors, setErrors] = useState<PlanRuleFormErrors>({});
  const [pending, setPending] = useState(false);
  const isNew = rule === undefined;
  const set = <K extends keyof PlanRuleFormValues>(key: K, value: PlanRuleFormValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }));
  // The stored template stays a choice even when the current version dropped it.
  const choices =
    values.template_key && !templates.some((t) => t.key === values.template_key)
      ? [
          ...templates,
          {
            key: values.template_key,
            title: `${values.template_key} (not in the current version)`,
          },
        ]
      : templates;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const invalid = validateRuleForm(values, isNew);
    if (Object.keys(invalid).length > 0) return setErrors(invalid);
    setPending(true);
    const refused = await onSubmit(values);
    setPending(false);
    setErrors(refused ?? {});
  }

  const describedBy = (field: keyof PlanRuleFormErrors) =>
    errors[field] ? `${id}-${field}-error` : undefined;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{isNew ? "New rule" : "Edit rule"}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={submit}
          noValidate
          aria-label="Rule form"
          className="grid gap-4 sm:grid-cols-2"
        >
          {isNew ? (
            <>
              <div className="grid gap-2">
                <Label htmlFor={`${id}-user`}>Employee</Label>
                <select
                  id={`${id}-user`}
                  className={selectClass}
                  value={values.user_id}
                  aria-invalid={errors.user_id ? true : undefined}
                  aria-describedby={describedBy("user_id")}
                  onChange={(e) => set("user_id", e.target.value)}
                >
                  <option value="">Choose an employee…</option>
                  {workers.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
                <FieldError id={`${id}-user_id-error`} error={errors.user_id} />
                {workers.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    The project has no field workers yet.
                  </p>
                )}
              </div>
              <div className="grid gap-2">
                <span className="text-sm font-medium">Outlet</span>
                <OutletPicker
                  projectId={projectId}
                  label="Outlet"
                  empty="Choose an outlet…"
                  value={values.outlet}
                  invalid={errors.outlet_id !== undefined}
                  onChange={(outlet) => set("outlet", outlet)}
                />
                <FieldError id={`${id}-outlet_id-error`} error={errors.outlet_id} />
                <p className="text-xs text-muted-foreground">
                  The rule assigns the outlet to the employee.
                </p>
              </div>
            </>
          ) : (
            <dl className="grid gap-1 text-sm sm:col-span-2" aria-label="Rule of">
              <div>
                <dt className="inline font-medium">Employee: </dt>
                <dd className="inline">{rule.user.name}</dd>
              </div>
              <div>
                <dt className="inline font-medium">Outlet: </dt>
                <dd className="inline">
                  {rule.outlet.external_code} · {rule.outlet.name}
                </dd>
              </div>
            </dl>
          )}

          <fieldset className="grid gap-2 sm:col-span-2">
            <legend className="mb-2 text-sm font-medium">Visits</legend>
            <div className="flex gap-4 text-sm">
              {(
                [
                  ["repeating", "Repeating"],
                  ["once", "One visit"],
                ] as const
              ).map(([kind, text]) => (
                <label key={kind} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name={`${id}-kind`}
                    checked={values.kind === kind}
                    onChange={() => set("kind", kind)}
                  />
                  {text}
                </label>
              ))}
            </div>
          </fieldset>

          {values.kind === "repeating" ? (
            <>
              <fieldset
                className="grid gap-2 sm:col-span-2"
                aria-describedby={describedBy("weekdays")}
              >
                <legend className="mb-2 text-sm font-medium">Days</legend>
                <div className="flex flex-wrap gap-4 text-sm">
                  {WEEKDAYS.map(({ day, short }) => (
                    <label key={day} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={values.weekdays.includes(day)}
                        onChange={(e) =>
                          set(
                            "weekdays",
                            e.target.checked
                              ? [...values.weekdays, day]
                              : values.weekdays.filter((d) => d !== day),
                          )
                        }
                      />
                      {short}
                    </label>
                  ))}
                </div>
                <FieldError id={`${id}-weekdays-error`} error={errors.weekdays} />
              </fieldset>
              <Field
                id={`${id}-cycle`}
                label="Every N weeks"
                inputMode="numeric"
                value={values.cycle_weeks}
                onChange={(e) => set("cycle_weeks", e.target.value)}
                error={errors.cycle_weeks}
                placeholder={`1–${CYCLE_WEEKS_MAX}`}
              />
              <div />
              <Field
                id={`${id}-from`}
                label="Valid from"
                type="date"
                value={values.valid_from}
                onChange={(e) => set("valid_from", e.target.value)}
                error={errors.valid_from}
              />
              <Field
                id={`${id}-to`}
                label="Valid to"
                type="date"
                value={values.valid_to}
                onChange={(e) => set("valid_to", e.target.value)}
                error={errors.valid_to}
              />
            </>
          ) : (
            <Field
              id={`${id}-date`}
              label="Date"
              type="date"
              value={values.date}
              onChange={(e) => set("date", e.target.value)}
              error={errors.date}
            />
          )}

          <div className="grid gap-2 sm:col-start-1">
            <Label htmlFor={`${id}-template`}>Template</Label>
            <select
              id={`${id}-template`}
              className={selectClass}
              value={values.template_key}
              aria-invalid={errors.template_key ? true : undefined}
              aria-describedby={describedBy("template_key")}
              onChange={(e) => set("template_key", e.target.value)}
            >
              <option value="">Any applicable</option>
              {choices.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.title}
                </option>
              ))}
            </select>
            <FieldError id={`${id}-template_key-error`} error={errors.template_key} />
            <p className="text-xs text-muted-foreground">
              «Any applicable»: the app offers the templates that apply to the outlet.
            </p>
          </div>
          <Field
            id={`${id}-position`}
            label="Order in the day"
            inputMode="numeric"
            placeholder={`Optional, 0–${POSITION_MAX}`}
            value={values.position}
            onChange={(e) => set("position", e.target.value)}
            error={errors.position}
          />

          <div className="grid gap-4 sm:col-span-2">
            <FormError message={errors.form} />
            <div className="flex gap-2">
              <Button type="submit" disabled={pending}>
                {isNew ? "Create rule" : "Save"}
              </Button>
              <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>
                Cancel
              </Button>
            </div>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
