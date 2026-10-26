import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLocationSettings, useUpdateLocationSettings } from "@/features/queries";
import { useT } from "@/i18n";
import {
  bodyOf,
  changed,
  daysError,
  formOf,
  LOCATION_RETENTION_DAYS,
  type LocationForm,
  type LocationSettings,
  shorter,
} from "@/lib/location-settings";

/**
 * «Location log» of the project settings (task L.6, ADR-0124 п. 9–10, В1, В2, В6): the switch and the
 * term in days, one form, one «Save». The employer informs the staff before turning it on; a shorter
 * term deletes within the hour, so it is confirmed.
 */
export function LocationSettingsCard({ projectId }: { projectId: string }) {
  const settings = useLocationSettings(projectId);
  const texts = useT();
  const m = texts.locationSettings;
  return (
    <Card id="location-log">
      <CardHeader>
        <CardTitle>
          <h2>{m.title}</h2>
        </CardTitle>
        <CardDescription>{m.help}</CardDescription>
      </CardHeader>
      <CardContent>
        {settings.error && (
          <p role="alert" className="text-sm text-destructive">
            {texts.common.couldNotLoad(settings.error.message)}
          </p>
        )}
        {settings.data && <LocationSettingsForm projectId={projectId} saved={settings.data} />}
      </CardContent>
    </Card>
  );
}

function LocationSettingsForm({
  projectId,
  saved,
}: {
  projectId: string;
  saved: LocationSettings;
}) {
  const update = useUpdateLocationSettings(projectId);
  const [edited, setEdited] = useState<LocationForm | undefined>();
  const [confirming, setConfirming] = useState(false);
  const form = edited ?? formOf(saved);
  const error = daysError(form);
  const body = bodyOf(form);
  const dirty = body !== undefined && changed(saved, body);
  const busy = update.isPending;
  const texts = useT();
  const m = texts.locationSettings;
  const set = (patch: Partial<LocationForm>) => setEdited({ ...form, ...patch });

  const save = (b: LocationSettings) =>
    update.mutate(b, {
      onSuccess: () => {
        setEdited(undefined);
        setConfirming(false);
      },
    });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!body || !dirty) return;
    if (shorter(saved, body)) setConfirming(true);
    else save(body);
  };

  return (
    <form aria-label={m.title} className="grid gap-4" onSubmit={submit}>
      <div className="grid gap-1">
        <label className="flex items-center gap-3 text-sm font-medium">
          <input
            type="checkbox"
            role="switch"
            aria-checked={form.enabled}
            className="size-4"
            checked={form.enabled}
            disabled={confirming || busy}
            onChange={(e) => set({ enabled: e.target.checked })}
          />
          {m.enabled}
        </label>
        {!form.enabled && <p className="text-sm text-muted-foreground">{m.offHelp}</p>}
      </div>
      {form.enabled && !saved.enabled && (
        <p
          role="note"
          className="rounded-lg border border-warning bg-warning-surface p-3 text-sm text-foreground"
        >
          {m.warning}
        </p>
      )}
      <div className="grid content-start gap-1">
        <Label htmlFor="location-retention">{m.days}</Label>
        <Input
          id="location-retention"
          type="number"
          inputMode="numeric"
          min={LOCATION_RETENTION_DAYS.min}
          max={LOCATION_RETENTION_DAYS.max}
          className="w-32"
          value={form.days}
          disabled={confirming || busy}
          aria-invalid={error !== undefined}
          aria-describedby="location-retention-help"
          onChange={(e) => set({ days: e.target.value })}
        />
        {error && <p className="text-xs text-destructive">{error}</p>}
        <p id="location-retention-help" className="text-xs text-muted-foreground">
          {m.daysHelp}
        </p>
      </div>
      {confirming && body ? (
        <div
          role="alertdialog"
          aria-label={m.shorten}
          className="grid gap-3 rounded-lg border border-warning bg-warning-surface p-4 text-sm"
        >
          <p>{m.shortenText(body.retention_days)}</p>
          <div className="flex gap-2">
            <Button type="button" disabled={busy} onClick={() => save(body)}>
              {busy ? texts.common.saving : m.shortenButton}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              {texts.common.cancel}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={!dirty || busy}>
            {busy ? texts.common.saving : texts.common.save}
          </Button>
          {update.isSuccess && edited === undefined && (
            <span className="text-sm text-muted-foreground">{texts.common.saved}</span>
          )}
        </div>
      )}
      {update.error && (
        <p role="alert" className="text-sm text-destructive">
          {texts.common.couldNotSave(update.error.message)}
        </p>
      )}
    </form>
  );
}
