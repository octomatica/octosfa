// Cancellation reasons of a project (task 3.6, ADR-0034 п. 4, ADR-0043): add, rename, deactivate
// and return. Keys never change and reasons are never deleted: visits refer to them by key.
import type { components } from "@sfa/api-client";
import { type FormEvent, useState } from "react";
import { AddIcon, EditIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCancelReasons, useCreateCancelReason, useUpdateCancelReason } from "@/features/queries";
import { useT } from "@/i18n";
import { slugKey } from "@/lib/builder/keys";
import { REASON_KEY_MAX, REASON_NAME_MAX, reasonErrors } from "@/lib/cancel-reasons";
import { ApiError, errorText } from "@/lib/errors";

type CancelReason = components["schemas"]["CancelReason"];

/** A refusal of the API by field: `body/key …` → key, `body/active …` → the row. */
function refusal(err: unknown): { field: "name" | "key" | "active" | "form"; text: string } {
  const text = errorText(err);
  if (!(err instanceof ApiError)) return { field: "form", text };
  const match = /^body\/(name|key|active) (.*)$/.exec(err.message);
  if (!match) return { field: "form", text };
  return { field: match[1] as "name" | "key" | "active", text: match[2] ?? text };
}

export function CancelReasonsCard({ projectId }: { projectId: string }) {
  const reasons = useCancelReasons(projectId);
  const texts = useT();
  const c = texts.cancelReasons;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{c.title}</h2>
        </CardTitle>
        <CardDescription>{c.help}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {reasons.isPending && (
          <p className="text-sm text-muted-foreground">{texts.common.loading}</p>
        )}
        {reasons.error && (
          <p role="alert" className="text-sm text-destructive">
            {texts.common.couldNotLoad(reasons.error.message)}
          </p>
        )}
        {reasons.data && (
          <>
            <ul aria-label={c.title} className="grid gap-2">
              {reasons.data.map((r) => (
                <ReasonRow key={r.id} projectId={projectId} reason={r} />
              ))}
            </ul>
            <NewReason projectId={projectId} taken={new Set(reasons.data.map((r) => r.key))} />
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ReasonRow({ projectId, reason }: { projectId: string; reason: CancelReason }) {
  const update = useUpdateCancelReason(projectId);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(reason.name);
  const error = update.error ? refusal(update.error) : undefined;
  const texts = useT();
  const c = texts.cancelReasons;

  const rename = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() === "" || name.trim().length > REASON_NAME_MAX) return;
    update.mutate(
      { reasonId: reason.id, name: name.trim() },
      { onSuccess: () => setEditing(false) },
    );
  };

  return (
    <li className="grid gap-1 border-b pb-2 text-sm last:border-0" aria-label={reason.name}>
      {editing ? (
        <form className="flex flex-wrap items-center gap-2" onSubmit={rename}>
          <Label htmlFor={`reason-${reason.id}`} className="sr-only">
            {c.nameOf(reason.key)}
          </Label>
          <Input
            id={`reason-${reason.id}`}
            className="w-64"
            value={name}
            maxLength={REASON_NAME_MAX}
            onChange={(e) => setName(e.target.value)}
          />
          <Button type="submit" size="sm" disabled={update.isPending || name.trim() === ""}>
            {texts.common.save}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setName(reason.name);
              setEditing(false);
              update.reset();
            }}
          >
            {texts.common.cancel}
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className={reason.active ? "font-medium" : "font-medium text-muted-foreground"}>
            {reason.name}
          </span>
          <span className="font-mono text-xs text-muted-foreground">{reason.key}</span>
          {!reason.active && <span className="text-xs text-muted-foreground">{c.inactive}</span>}
          <span className="ml-auto flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                update.reset();
                setEditing(true);
              }}
            >
              <EditIcon className="size-4" />
              {c.rename}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={update.isPending}
              onClick={() => update.mutate({ reasonId: reason.id, active: !reason.active })}
            >
              {reason.active ? c.deactivate : c.activate}
            </Button>
          </span>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error.text}
        </p>
      )}
    </li>
  );
}

function NewReason({ projectId, taken }: { projectId: string; taken: ReadonlySet<string> }) {
  const create = useCreateCancelReason(projectId);
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  /** The key follows the name until the admin edits it. */
  const [keyEdited, setKeyEdited] = useState(false);
  const [shown, setShown] = useState(false);
  const errors = reasonErrors(name, key, taken);
  const refused = create.error ? refusal(create.error) : undefined;
  const c = useT().cancelReasons;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setShown(true);
    if (errors.name || errors.key) return;
    create.mutate(
      { key, name: name.trim() },
      {
        onSuccess: () => {
          setName("");
          setKey("");
          setKeyEdited(false);
          setShown(false);
        },
      },
    );
  };

  const nameError = (shown && errors.name) || (refused?.field === "name" && refused.text);
  // The key is checked as it is typed (it follows the name); the name only on submit.
  const keyErrorText =
    ((shown || name !== "") && errors.key) || (refused?.field === "key" && refused.text);
  return (
    <form aria-label={c.add} className="flex flex-wrap items-start gap-3" onSubmit={submit}>
      <div className="grid gap-1">
        <Label htmlFor="reason-name">{c.newReason}</Label>
        <Input
          id="reason-name"
          className="w-64"
          value={name}
          maxLength={REASON_NAME_MAX}
          aria-invalid={nameError ? true : undefined}
          onChange={(e) => {
            setName(e.target.value);
            if (!keyEdited) setKey(slugKey(e.target.value, "reason").slice(0, REASON_KEY_MAX));
            create.reset();
          }}
        />
        {nameError && <p className="text-xs text-destructive">{nameError}</p>}
      </div>
      <div className="grid gap-1">
        <Label htmlFor="reason-key">{c.key}</Label>
        <Input
          id="reason-key"
          className="w-48 font-mono"
          value={key}
          maxLength={REASON_KEY_MAX}
          aria-invalid={keyErrorText ? true : undefined}
          onChange={(e) => {
            setKey(e.target.value);
            setKeyEdited(true);
            create.reset();
          }}
        />
        {keyErrorText ? (
          <p className="text-xs text-destructive">{keyErrorText}</p>
        ) : (
          <p className="text-xs text-muted-foreground">{c.keyHelp}</p>
        )}
      </div>
      <Button type="submit" className="mt-6" disabled={create.isPending}>
        <AddIcon className="size-4" />
        {c.addReason}
      </Button>
      {refused?.field === "form" && (
        <p role="alert" className="basis-full text-sm text-destructive">
          {c.couldNotAdd(refused.text)}
        </p>
      )}
    </form>
  );
}
