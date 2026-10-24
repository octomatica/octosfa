import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  useMessengerSettings,
  usePreviewMessengerSettings,
  useUpdateMessengerSettings,
} from "@/features/queries";
import { useT } from "@/i18n";
import {
  bodyOf,
  changed,
  formErrors,
  formOf,
  type MessengerForm,
  type MessengerSettings,
  type MessengerSettingsPreview,
  shorter,
  shorterText,
} from "@/lib/messenger-settings";
import { RETENTION_MONTHS } from "@/lib/retention";

/**
 * «Messenger» of the project settings (task M.9, RFC-4 «Мессенджер», ADR-0104, ADR-0110): the switch,
 * the terms of messages and of photos and files, the flags of team chats and «Announcements» — one
 * form, one «Save». A shorter term is confirmed with what it deletes in 14 days, as for photos.
 */
export function MessengerSettingsCard({ projectId }: { projectId: string }) {
  const settings = useMessengerSettings(projectId);
  const texts = useT();
  const m = texts.messengerSettings;
  return (
    <Card id="messenger">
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
        {settings.data && <MessengerSettingsForm projectId={projectId} saved={settings.data} />}
      </CardContent>
    </Card>
  );
}

function MessengerSettingsForm({
  projectId,
  saved,
}: {
  projectId: string;
  saved: MessengerSettings;
}) {
  const preview = usePreviewMessengerSettings(projectId);
  const update = useUpdateMessengerSettings(projectId);
  const [edited, setEdited] = useState<MessengerForm | undefined>();
  const [confirming, setConfirming] = useState<MessengerSettingsPreview | undefined>();
  const form = edited ?? formOf(saved);
  const errors = formErrors(form);
  const valid = errors.retention === undefined && errors.media === undefined;
  const body = valid ? bodyOf(form) : undefined;
  const dirty = body !== undefined && changed(saved, body);
  const busy = preview.isPending || update.isPending;
  const texts = useT();
  const m = texts.messengerSettings;
  const set = (patch: Partial<MessengerForm>) => setEdited({ ...form, ...patch });

  const save = (b: MessengerSettings) =>
    update.mutate(b, {
      onSettled: () => preview.reset(),
      onSuccess: () => {
        setEdited(undefined);
        setConfirming(undefined);
      },
    });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!body || !dirty) return;
    if (!shorter(saved, body)) return save(body);
    preview.mutate(
      {
        retention_months: body.retention_months,
        media_retention_months: body.media_retention_months,
      },
      { onSuccess: setConfirming },
    );
  };
  const locked = confirming !== undefined;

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
            disabled={locked || busy}
            onChange={(e) => set({ enabled: e.target.checked })}
          />
          {m.enabled}
        </label>
        {!form.enabled && <p className="text-sm text-muted-foreground">{m.offHelp}</p>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Term
          id="chat-retention"
          label={m.retention}
          help={m.retentionHelp}
          value={form.retention}
          error={errors.retention}
          disabled={locked || busy}
          onChange={(retention) => set({ retention })}
        />
        <Term
          id="chat-media-retention"
          label={m.media}
          help={m.mediaHelp}
          value={form.media}
          error={errors.media}
          disabled={locked || busy}
          onChange={(media) => set({ media })}
        />
      </div>
      <fieldset className="grid gap-2 text-sm">
        <legend className="mb-2 font-medium">{m.chats}</legend>
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            className="mt-0.5 size-4"
            checked={form.teamChats}
            disabled={locked || busy}
            onChange={(e) => set({ teamChats: e.target.checked })}
          />
          {m.teamChats}
        </label>
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            className="mt-0.5 size-4"
            checked={form.announcements}
            disabled={locked || busy}
            onChange={(e) => set({ announcements: e.target.checked })}
          />
          {m.announcements}
        </label>
        <p className="text-muted-foreground">{m.flagsHelp}</p>
      </fieldset>
      {confirming && body ? (
        <div
          role="alertdialog"
          aria-label={m.shorten}
          className="grid gap-3 rounded-lg border border-warning bg-warning-surface p-4 text-sm"
        >
          <p>{shorterText(confirming)}</p>
          <div className="flex gap-2">
            <Button type="button" disabled={busy} onClick={() => save(body)}>
              {update.isPending ? texts.common.saving : m.shortenButton}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setConfirming(undefined);
                preview.reset();
              }}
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
          {update.isSuccess && edited === undefined ? (
            <span className="text-sm text-muted-foreground">{texts.common.saved}</span>
          ) : (
            <span className="text-xs text-muted-foreground">{m.shortenNote}</span>
          )}
        </div>
      )}
      {(update.error || preview.error) && (
        <p role="alert" className="text-sm text-destructive">
          {texts.common.couldNotSave((update.error ?? preview.error)?.message ?? "")}
        </p>
      )}
    </form>
  );
}

function Term({
  id,
  label,
  help,
  value,
  error,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  help: string;
  value: string;
  error: string | undefined;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid content-start gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={RETENTION_MONTHS.min}
        max={RETENTION_MONTHS.max}
        className="w-32"
        value={value}
        disabled={disabled}
        aria-invalid={error !== undefined}
        aria-describedby={`${id}-help`}
        onChange={(e) => onChange(e.target.value)}
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
      <p id={`${id}-help`} className="text-xs text-muted-foreground">
        {help}
      </p>
    </div>
  );
}
