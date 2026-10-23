import { Link } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  usePhotoRetention,
  usePreviewPhotoRetention,
  useUpdatePhotoRetention,
} from "@/features/queries";
import { useT } from "@/i18n";
import { localDate } from "@/lib/plan";
import {
  deletedText,
  nextDeletionText,
  type PhotoRetentionPreview,
  RETENTION_MONTHS,
  reminderKey,
  reminderStep,
  reminderText,
  shorterText,
} from "@/lib/retention";

/** The grey plate in place of a photo deleted by retention (В3, S7-3). */
export function DeletedPhoto({
  deletedAt,
  timeZone,
  className = "h-32 w-40",
}: {
  deletedAt: string;
  timeZone: string;
  className?: string;
}) {
  return (
    <div
      className={`grid place-items-center rounded-md border bg-muted p-2 text-center text-xs text-muted-foreground ${className}`}
    >
      {deletedText(deletedAt, timeZone)}
    </div>
  );
}

const readDismissed = (key: string) => {
  try {
    return window.localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
};

/**
 * The yellow strip on the home page before the first deletion of photos (В3): 3 months, 1 month and
 * 2 weeks before it. «Dismiss» hides it until the next step; only for those who may change the term.
 */
export function RetentionReminder({
  projectId,
  timeZone,
  enabled,
}: {
  projectId: string;
  timeZone: string;
  enabled: boolean;
}) {
  const retention = usePhotoRetention(projectId, enabled);
  const [dismissed, setDismissed] = useState<string | undefined>();
  const r = useT().retention;
  const data = retention.data;
  const step = data && reminderStep(data, localDate(new Date(), timeZone));
  if (!data || !step || !data.next_deletion) return null;
  const key = reminderKey(projectId, step, data.next_deletion.date);
  if (dismissed === key || readDismissed(key)) return null;
  const dismiss = () => {
    try {
      window.localStorage.setItem(key, "1");
    } catch {
      // A browser without storage shows the strip again next time.
    }
    setDismissed(key);
  };
  return (
    <section
      aria-label={r.title}
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-warning bg-warning-surface px-4 py-3 text-sm"
    >
      <span>
        {reminderText(data)} ·{" "}
        <Link
          to="/projects/$projectId/settings"
          params={{ projectId }}
          hash="photo-retention"
          className="font-medium underline"
        >
          {r.change}
        </Link>
      </span>
      <Button variant="ghost" size="sm" className="ml-auto" onClick={dismiss}>
        {r.dismiss}
      </Button>
    </section>
  );
}

/**
 * «Photo retention» of the project settings (В3): the term in months, the next deletion; a shorter
 * term is confirmed with the number of photos and the day, and deletes nothing earlier than 14 days.
 */
export function PhotoRetentionCard({ projectId }: { projectId: string }) {
  const retention = usePhotoRetention(projectId);
  const preview = usePreviewPhotoRetention(projectId);
  const update = useUpdatePhotoRetention(projectId);
  const [months, setMonths] = useState<string | undefined>();
  const [confirming, setConfirming] = useState<PhotoRetentionPreview | undefined>();
  const saved = retention.data?.months;
  const value = months ?? (saved === undefined ? "" : String(saved));
  const parsed = Number(value);
  const valid =
    Number.isInteger(parsed) && parsed >= RETENTION_MONTHS.min && parsed <= RETENTION_MONTHS.max;
  const changed = valid && parsed !== saved;
  const busy = preview.isPending || update.isPending;
  const texts = useT();
  const r = texts.retention;

  const save = (n: number) =>
    update.mutate(n, {
      onSuccess: () => {
        setMonths(undefined);
        setConfirming(undefined);
      },
    });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!changed || saved === undefined) return;
    if (parsed > saved) return save(parsed);
    preview.mutate(parsed, { onSuccess: setConfirming });
  };

  return (
    <Card id="photo-retention">
      <CardHeader>
        <CardTitle>
          <h2>{r.title}</h2>
        </CardTitle>
        <CardDescription>{r.help}</CardDescription>
      </CardHeader>
      <CardContent>
        {retention.error && (
          <p role="alert" className="text-sm text-destructive">
            {texts.common.couldNotLoad(retention.error.message)}
          </p>
        )}
        {retention.data && (
          <form aria-label={r.title} className="grid gap-4" onSubmit={submit}>
            <div className="grid gap-1">
              <Label htmlFor="retention-months">{r.months}</Label>
              <Input
                id="retention-months"
                type="number"
                inputMode="numeric"
                min={RETENTION_MONTHS.min}
                max={RETENTION_MONTHS.max}
                className="w-32"
                value={value}
                disabled={confirming !== undefined}
                aria-invalid={!valid}
                onChange={(e) => setMonths(e.target.value)}
              />
              {!valid && (
                <p className="text-xs text-destructive">
                  {r.range(RETENTION_MONTHS.min, RETENTION_MONTHS.max)}
                </p>
              )}
              <p className="text-sm text-muted-foreground">{nextDeletionText(retention.data)}</p>
            </div>
            {confirming ? (
              <div
                role="alertdialog"
                aria-label={r.shorten}
                className="grid gap-3 rounded-lg border border-warning bg-warning-surface p-4 text-sm"
              >
                <p>{shorterText(confirming)}</p>
                <div className="flex gap-2">
                  <Button type="button" disabled={busy} onClick={() => save(confirming.months)}>
                    {update.isPending ? texts.common.saving : r.shortenButton}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => setConfirming(undefined)}
                  >
                    {texts.common.cancel}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <Button type="submit" disabled={!changed || busy}>
                  {busy ? texts.common.saving : texts.common.save}
                </Button>
                {update.isSuccess && months === undefined && (
                  <span className="text-sm text-muted-foreground">{texts.common.saved}</span>
                )}
              </div>
            )}
            {(update.error || preview.error) && (
              <p role="alert" className="text-sm text-destructive">
                {texts.common.couldNotSave((update.error ?? preview.error)?.message ?? "")}
              </p>
            )}
          </form>
        )}
      </CardContent>
    </Card>
  );
}
