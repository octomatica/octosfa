import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  type AppRelease,
  formValues,
  minimumConfirmation,
  minimumConfirmationText,
  NOTES_MAX_LENGTH,
  PLATFORM_LABELS,
  PLATFORMS,
  type ReleaseFormErrors,
  type ReleaseFormValues,
  STATUS_LABELS,
  STATUSES,
  validateReleaseForm,
} from "@/lib/app-versions";
import { Field, FormError } from "./field";

const SELECT = "h-9 rounded-md border bg-transparent px-2 text-sm";

function FieldError({ id, message }: { id: string; message?: string | undefined }) {
  return message ? (
    <p id={id} className="text-sm text-destructive">
      {message}
    </p>
  ) : null;
}

/**
 * Fields of a release of the mobile app (task 7.7, ADR-0069 п. 15), Platform admin only. A new
 * release has no «Minimum supported»: the minimum is marked when editing, after the confirmation
 * with the devices in use it sends to the update screen. `onSubmit` returns the errors of a
 * refused request.
 */
export function ReleaseForm({
  release,
  onSubmit,
  onCancel,
}: {
  release?: AppRelease;
  onSubmit: (values: ReleaseFormValues) => Promise<ReleaseFormErrors | undefined>;
  onCancel: () => void;
}) {
  const [values, setValues] = useState(() => formValues(release));
  const [errors, setErrors] = useState<ReleaseFormErrors>({});
  const [pending, setPending] = useState(false);
  /** Devices below the new minimum, while the admin is asked to confirm it. */
  const [confirming, setConfirming] = useState<number | undefined>();
  const prefix = release ? `release-${release.id}` : "new-release";
  const set = (change: Partial<ReleaseFormValues>) => setValues((v) => ({ ...v, ...change }));

  async function save() {
    setPending(true);
    const refused = await onSubmit(values);
    setPending(false);
    setConfirming(undefined);
    setErrors(refused ?? {});
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const invalid = validateReleaseForm(values, release);
    if (Object.keys(invalid).length > 0) return setErrors(invalid);
    setErrors({});
    const below = release && minimumConfirmation(release, values);
    if (below !== undefined) return setConfirming(below);
    void save();
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label={release ? `Release ${release.version}` : "New release"}
      className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2"
    >
      <Field
        id={`${prefix}-version`}
        label="Version"
        placeholder="1.2.0"
        autoComplete="off"
        value={values.version}
        onChange={(e) => set({ version: e.target.value })}
        error={errors.version}
      />
      <Field
        id={`${prefix}-build`}
        label="Build"
        inputMode="numeric"
        autoComplete="off"
        value={values.build}
        onChange={(e) => set({ build: e.target.value })}
        error={errors.build}
      />
      <fieldset
        className="grid gap-2"
        aria-invalid={errors.platforms ? true : undefined}
        aria-describedby={errors.platforms ? `${prefix}-platforms-error` : undefined}
      >
        <legend className="mb-2 text-sm font-medium">Platforms</legend>
        <div className="flex gap-4">
          {PLATFORMS.map((p) => (
            <Label key={p} className="font-normal">
              <input
                type="checkbox"
                checked={values.platforms.includes(p)}
                onChange={(e) =>
                  set({
                    platforms: e.target.checked
                      ? [...values.platforms, p]
                      : values.platforms.filter((x) => x !== p),
                  })
                }
              />
              {PLATFORM_LABELS[p]}
            </Label>
          ))}
        </div>
        <FieldError id={`${prefix}-platforms-error`} message={errors.platforms} />
      </fieldset>
      <div className="grid gap-2">
        <Label htmlFor={`${prefix}-status`}>Status</Label>
        <select
          id={`${prefix}-status`}
          className={SELECT}
          value={values.status}
          // The minimum is not taken off silently: a checked box on another status is an error
          // until the admin unchecks it (ADR-0069 п. 15).
          onChange={(e) => set({ status: e.target.value as ReleaseFormValues["status"] })}
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </div>
      <Field
        id={`${prefix}-date`}
        label="Release date"
        type="date"
        value={values.releasedAt}
        onChange={(e) => set({ releasedAt: e.target.value })}
        error={errors.releasedAt}
      />
      {release && (
        <div className="grid content-end gap-2">
          <Label className="font-normal">
            <input
              type="checkbox"
              checked={values.minSupported}
              disabled={values.status !== "released" && !values.minSupported}
              aria-describedby={`${prefix}-minimum-hint`}
              onChange={(e) => set({ minSupported: e.target.checked })}
            />
            Minimum supported
          </Label>
          <p id={`${prefix}-minimum-hint`} className="text-xs text-muted-foreground">
            {values.status === "released"
              ? "Older apps send their data, then ask to update. Takes the mark off the previous minimum."
              : "Only a released version can be the minimum."}
          </p>
          <FieldError id={`${prefix}-minimum-error`} message={errors.minSupported} />
        </div>
      )}
      <div className="grid gap-2 sm:col-span-2">
        <Label htmlFor={`${prefix}-notes`}>Release notes (Markdown)</Label>
        <textarea
          id={`${prefix}-notes`}
          rows={5}
          maxLength={NOTES_MAX_LENGTH}
          className="rounded-md border bg-transparent px-3 py-2 text-sm"
          placeholder={"What changed for users, in English.\n\n- Faster sync\n- Fixed photo upload"}
          value={values.notes}
          aria-invalid={errors.notes ? true : undefined}
          aria-describedby={errors.notes ? `${prefix}-notes-error` : undefined}
          onChange={(e) => set({ notes: e.target.value })}
        />
        <FieldError id={`${prefix}-notes-error`} message={errors.notes} />
      </div>
      <div className="grid gap-2 sm:col-span-2">
        <FormError message={errors.form} />
        {confirming === undefined ? (
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : release ? "Save" : "Add release"}
            </Button>
            <Button type="button" variant="ghost" disabled={pending} onClick={onCancel}>
              Cancel
            </Button>
          </div>
        ) : (
          <fieldset
            aria-label="Confirm the minimum"
            className="grid gap-3 rounded-lg border border-warning bg-warning-surface p-4 text-sm"
          >
            <p>{minimumConfirmationText(confirming, values.version.trim())}</p>
            <div className="flex gap-2">
              <Button type="button" disabled={pending} onClick={() => void save()}>
                {pending ? "Saving…" : `Yes, make ${values.version.trim()} the minimum`}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={() => setConfirming(undefined)}
              >
                Back
              </Button>
            </div>
          </fieldset>
        )}
      </div>
    </form>
  );
}
