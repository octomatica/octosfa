// Outcome of an action on the visit-config draft (task 2.8, ADR-0028), shared by the visit template
// page and the visit builder (task 2.9): publication errors by place, the change summary, conflicts.
import type { components } from "@sfa/api-client";
import { Link } from "@tanstack/react-router";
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
  if (path === "") return "the document";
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
    return { error: `Not a JSON file: ${(err as Error).message}` };
  }
  if (document === null || typeof document !== "object" || Array.isArray(document)) {
    return { error: "The file must hold one JSON object" };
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
  if (devices === null) {
    return "Could not check which devices understand this version. The version is published.";
  }
  if (devices.length === 0) return undefined;
  const which =
    devices.length === 1 ? "1 device has an app" : `${devices.length} devices have an app`;
  return `${which} that does not understand this version. They keep using the previous version until the app is updated:`;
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
  switch (outcome.kind) {
    case "uploaded":
      return <Alert>The file is in the draft. Publish it to make it the current version.</Alert>;
    case "reverted":
      return <Alert>The draft is the current version again.</Alert>;
    case "published": {
      const warning = withoutTemplateText(outcome.withoutTemplate);
      const devices = outdatedDevicesText(outcome.outdatedDevices);
      return (
        <Alert className="grid gap-2">
          <p>Published version {outcome.version}. It is now the current version.</p>
          {outcome.changes === null ? (
            <p>The first version.</p>
          ) : (
            <>
              <p>{summarizeChanges(outcome.changes)}.</p>
              {outcome.changes.length > 0 && (
                <ul aria-label="Changes" className="list-disc pl-5 text-sm">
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
                <ul aria-label="Outdated devices" className="list-disc pl-5">
                  {outcome.outdatedDevices.map((d) => (
                    <li key={d.device_id}>
                      {d.user_name} — {d.model}, app {d.app_version}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {warning && (
            <p className="text-sm text-destructive">
              {warning}{" "}
              <Link to="/projects/$projectId/plan" params={{ projectId }} className="underline">
                Open the visit plan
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
            Another admin saved the draft
            {outcome.draft.saved_at ? ` at ${formatTime(outcome.draft.saved_at)}` : ""}. Load the
            current draft to continue.
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onReload}>
              Load current draft
            </Button>
            {mine && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => download("visit-template-mine.json", mine)}
              >
                Download my file
              </Button>
            )}
          </div>
        </Alert>
      );
    }
    case "issues":
      return (
        <Alert variant="destructive" className="grid gap-2">
          <p>The draft was not published; the current version is unchanged.</p>
          <Table aria-label="Errors">
            <TableHeader>
              <TableRow>
                <TableHead>Where</TableHead>
                <TableHead>Error</TableHead>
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
