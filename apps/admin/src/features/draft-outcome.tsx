// Outcome of an action on the visit-config draft (task 2.8, ADR-0028), shared by the visit template
// page and the visit builder (task 2.9): publication errors by place, the change summary, conflicts.
import type { components } from "@sfa/api-client";
import { Link } from "@tanstack/react-router";
import { DownloadIcon, RefreshIcon } from "@/components/icons";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { t, useT } from "@/i18n";
import { intlLocale } from "@/i18n/format";
import { describeChange, summarizeChanges } from "@/lib/config-changes";
import { ApiError, cannotReach } from "@/lib/errors";
import { withoutTemplateText } from "@/lib/plan";

export type PublishIssue = components["schemas"]["PublishIssue"];
export type ConfigDraft = components["schemas"]["ConfigDraft"];
export type ConfigChange = components["schemas"]["ConfigChange"];
type PublishedConfigDraft = components["schemas"]["PublishedConfigDraft"];
type WithoutTemplate = PublishedConfigDraft["plan_rules_without_template"];
type OutdatedDevices = PublishedConfigDraft["outdated_devices"];

/** Outcome of the last action on the draft (task 2.8, ADR-0028). */
export type Outcome =
  | { kind: "uploaded" }
  | { kind: "reverted" }
  | {
      kind: "published";
      version: number;
      changes: ConfigChange[] | null;
      /** Active plan rules whose templates the version dropped (ADR-0039 п. 3). */
      withoutTemplate: WithoutTemplate;
      /** Devices in use whose app does not understand the version (ADR-0044 п. 6). */
      outdatedDevices: OutdatedDevices;
    }
  | { kind: "issues"; issues: PublishIssue[]; document: unknown }
  /** The draft was saved by someone else; `mine` — the file the admin tried to upload. */
  | { kind: "conflict"; draft: ConfigDraft; mine?: Record<string, unknown> }
  | { kind: "error"; message: string };

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleString(intlLocale(), { dateStyle: "medium", timeStyle: "short" });

/**
 * Where `path` (`templates.0.blocks.1.questions.0.type`) points in `document`, by the keys of the
 * templates, blocks, questions and options on the way: `slice1_visit › checks › price › type`.
 */
export function describePath(document: unknown, path: string): string {
  if (path === "") return t().template.theDocument;
  const names: string[] = [];
  let node: unknown = document;
  const segments = path.split(".");
  segments.forEach((segment, i) => {
    const next =
      node !== null && typeof node === "object"
        ? (node as Record<string, unknown>)[segment]
        : undefined;
    const key =
      next !== null && typeof next === "object" && !Array.isArray(next)
        ? (next as { key?: unknown }).key
        : undefined;
    const parentIsList = Array.isArray(node);
    if (parentIsList && typeof key === "string") names.push(key);
    else if (parentIsList) names.push(`#${Number(segment) + 1}`);
    else if (i === segments.length - 1 || !Array.isArray(next)) names.push(segment);
    node = next;
  });
  return names.join(" › ");
}

/** Saves `document` as a pretty-printed JSON file in the browser. */
export function download(fileName: string, document: unknown) {
  const blob = new Blob([`${JSON.stringify(document, null, 2)}\n`], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = window.document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  // Some browsers start the download after `click` returns: free the URL a little later.
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** The JSON object of a chosen file, or why it is not one. */
export async function readJsonObject(
  file: File,
): Promise<{ document: Record<string, unknown> } | { error: string }> {
  let document: unknown;
  try {
    document = JSON.parse(await file.text());
  } catch (err) {
    return { error: t().template.notJson((err as Error).message) };
  }
  if (document === null || typeof document !== "object" || Array.isArray(document)) {
    return { error: t().template.oneObject };
  }
  return { document: document as Record<string, unknown> };
}

/** A publication as the outcome to show. */
export const publishedOutcome = (v: PublishedConfigDraft): Outcome => ({
  kind: "published",
  version: v.version,
  changes: v.changes,
  withoutTemplate: v.plan_rules_without_template ?? [],
  // An answer without the field (an API before task 3.8) has no warning; `null` — not read.
  outdatedDevices: v.outdated_devices === undefined ? [] : v.outdated_devices,
});

/** The warning of a publication some devices cannot use yet (ADR-0044 п. 6). */
export function outdatedDevicesText(devices: OutdatedDevices): string | undefined {
  if (devices === null) return t().template.devicesUnknown;
  if (devices.length === 0) return undefined;
  return t().template.outdated(devices.length);
}

/** A refused request as the outcome to show. */
export function failure(err: unknown, mine?: Record<string, unknown>, document?: unknown): Outcome {
  if (err instanceof ApiError && err.status === 409) {
    const body = err.body as components["schemas"]["ConfigDraftConflict"];
    if (body.code === "draft_conflict") {
      return { kind: "conflict", draft: body.draft, ...(mine ? { mine } : {}) };
    }
  }
  if (err instanceof ApiError && err.status === 422) {
    const { issues } = err.body as components["schemas"]["PublishRejected"];
    return { kind: "issues", issues, document };
  }
  return { kind: "error", message: err instanceof ApiError ? err.message : cannotReach() };
}

export function OutcomeView({
  outcome,
  projectId,
  onReload,
  onIssue,
}: {
  outcome: Outcome;
  /** The project of the draft: the warning about plan rules links to its visit plan. */
  projectId: string;
  onReload: () => void;
  /** Shows the element of an issue (the builder selects it). */
  onIssue?: (path: string) => void;
}) {
  const m = useT().template;
  switch (outcome.kind) {
    case "uploaded":
      return <Alert>{m.uploaded}</Alert>;
    case "reverted":
      return <Alert>{m.reverted}</Alert>;
    case "published": {
      const warning = withoutTemplateText(outcome.withoutTemplate);
      const devices = outdatedDevicesText(outcome.outdatedDevices);
      return (
        <Alert className="grid gap-2">
          <p>{m.publishedVersion(outcome.version)}</p>
          {outcome.changes === null ? (
            <p>{m.firstVersion}</p>
          ) : (
            <>
              <p>{summarizeChanges(outcome.changes)}.</p>
              {outcome.changes.length > 0 && (
                <ul aria-label={m.changes} className="list-disc pl-5 text-sm">
                  {outcome.changes.map((c) => (
                    <li key={`${c.kind}:${c.template}:${c.key}`}>{describeChange(c)}</li>
                  ))}
                </ul>
              )}
            </>
          )}
          {devices && (
            <div className="grid gap-1 text-sm text-destructive">
              <p>{devices}</p>
              {outcome.outdatedDevices && (
                <ul aria-label={m.outdatedDevices} className="list-disc pl-5">
                  {outcome.outdatedDevices.map((d) => (
                    <li key={d.device_id}>{m.deviceLine(d.user_name, d.model, d.app_version)}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {warning && (
            <p className="text-sm text-destructive">
              {warning}{" "}
              <Link to="/projects/$projectId/plan" params={{ projectId }} className="underline">
                {m.openPlan}
              </Link>
            </p>
          )}
        </Alert>
      );
    }
    case "conflict": {
      const { mine } = outcome;
      return (
        <Alert variant="destructive" className="grid gap-2">
          <p>
            {m.conflict(outcome.draft.saved_at ? formatTime(outcome.draft.saved_at) : undefined)}
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onReload}>
              <RefreshIcon className="size-4" />
              {m.loadCurrent}
            </Button>
            {mine && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => download("visit-template-mine.json", mine)}
              >
                <DownloadIcon className="size-4" />
                {m.downloadMine}
              </Button>
            )}
          </div>
        </Alert>
      );
    }
    case "issues":
      return (
        <Alert variant="destructive" className="grid gap-2">
          <p>{m.notPublished}</p>
          <Table aria-label={m.errors}>
            <TableHeader>
              <TableRow>
                <TableHead>{m.where}</TableHead>
                <TableHead>{m.error}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {outcome.issues.map((issue) => (
                <TableRow key={`${issue.path}:${issue.code}:${issue.message}`}>
                  <TableCell>
                    {onIssue ? (
                      <button
                        type="button"
                        className="text-left underline"
                        onClick={() => onIssue(issue.path)}
                      >
                        {describePath(outcome.document, issue.path)}
                      </button>
                    ) : (
                      <div>{describePath(outcome.document, issue.path)}</div>
                    )}
                    <code className="text-xs text-muted-foreground">{issue.path}</code>
                  </TableCell>
                  <TableCell>{issue.message}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Alert>
      );
    case "error":
      return <Alert variant="destructive">{outcome.message}</Alert>;
  }
}
