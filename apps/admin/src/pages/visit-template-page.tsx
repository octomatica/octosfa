import type { components } from "@sfa/api-client";
import { Link, useParams } from "@tanstack/react-router";
import { type FormEvent, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  useConfigDraft,
  useConfigVersions,
  useDraftActions,
  useFetchConfigVersion,
  useProjects,
} from "@/features/queries";
import { canPublishConfig } from "@/lib/access";
import { useApi } from "@/lib/api-context";
import { describeChange, summarizeChanges } from "@/lib/config-changes";
import { ApiError, CANNOT_REACH } from "@/lib/errors";
import { LoadState, PageTitle } from "./app-layout";

type PublishIssue = components["schemas"]["PublishIssue"];
type ConfigDraft = components["schemas"]["ConfigDraft"];
type ConfigChange = components["schemas"]["ConfigChange"];

/** Outcome of the last action on the draft (task 2.8, ADR-0028). */
type Outcome =
  | { kind: "uploaded" }
  | { kind: "reverted" }
  | { kind: "published"; version: number; changes: ConfigChange[] | null }
  | { kind: "issues"; issues: PublishIssue[]; document: unknown }
  /** The draft was saved by someone else; `mine` — the file the admin tried to upload. */
  | { kind: "conflict"; draft: ConfigDraft; mine?: Record<string, unknown> }
  | { kind: "error"; message: string };

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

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
function download(fileName: string, document: unknown) {
  const blob = new Blob([`${JSON.stringify(document, null, 2)}\n`], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = window.document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  // Some browsers start the download after `click` returns: free the URL a little later.
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** A refused request as the outcome to show. */
function failure(err: unknown, mine?: Record<string, unknown>, document?: unknown): Outcome {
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
  return { kind: "error", message: err instanceof ApiError ? err.message : CANNOT_REACH };
}

function draftStatus(draft: ConfigDraft, hasCurrent: boolean): string {
  if (draft.saved_at) return `Draft saved ${formatTime(draft.saved_at)}.`;
  return hasCurrent ? "The draft is the current version." : "The draft is empty.";
}

function OutcomeView({ outcome, onReload }: { outcome: Outcome; onReload: () => void }) {
  switch (outcome.kind) {
    case "uploaded":
      return <Alert>The file is in the draft. Publish it to make it the current version.</Alert>;
    case "reverted":
      return <Alert>The draft is the current version again.</Alert>;
    case "published":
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
        </Alert>
      );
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
                    <div>{describePath(outcome.document, issue.path)}</div>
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

/**
 * The draft (task 2.8, ADR-0028): a JSON file goes into the draft, «Publish» makes the draft the
 * next version, «Revert changes» makes it the current version again.
 */
function DraftCard({ projectId, hasCurrent }: { projectId: string; hasCurrent: boolean }) {
  const draft = useConfigDraft(projectId, true);
  const { save, revert, publish } = useDraftActions(projectId);
  const fileInput = useRef<HTMLInputElement>(null);
  const [outcome, setOutcome] = useState<Outcome>();
  // After a conflict nothing is sent until the admin loads the current draft: otherwise Publish
  // would publish someone else's draft the admin has not seen (ADR-0028 п. 1).
  const busy =
    save.isPending || revert.isPending || publish.isPending || outcome?.kind === "conflict";
  const current = draft.data;

  async function upload(event: FormEvent) {
    event.preventDefault();
    if (!current) return;
    const file = fileInput.current?.files?.[0];
    if (!file) {
      setOutcome({ kind: "error", message: "Choose a JSON file" });
      return;
    }
    let document: unknown;
    try {
      document = JSON.parse(await file.text());
    } catch (err) {
      setOutcome({ kind: "error", message: `Not a JSON file: ${(err as Error).message}` });
      return;
    }
    if (document === null || typeof document !== "object" || Array.isArray(document)) {
      setOutcome({ kind: "error", message: "The file must hold one JSON object" });
      return;
    }
    const mine = document as Record<string, unknown>;
    setOutcome(
      await save.mutateAsync({ revision: current.revision, document: mine }).then(
        (): Outcome => ({ kind: "uploaded" }),
        (err: unknown) => failure(err, mine),
      ),
    );
  }

  async function onPublish() {
    if (!current) return;
    const { document } = current;
    setOutcome(
      await publish.mutateAsync(current.revision).then(
        (v): Outcome => ({ kind: "published", version: v.version, changes: v.changes }),
        (err: unknown) => failure(err, undefined, document),
      ),
    );
  }

  async function onRevert() {
    if (!current) return;
    setOutcome(
      await revert.mutateAsync(current.revision).then(
        (): Outcome => ({ kind: "reverted" }),
        (err: unknown) => failure(err),
      ),
    );
  }

  const reload = () => {
    setOutcome(undefined);
    void draft.refetch();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Draft</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <LoadState isPending={draft.isPending} error={draft.error} />
        {current && (
          <>
            <p className="text-sm">{draftStatus(current, hasCurrent)}</p>
            <form className="grid gap-4" onSubmit={(e) => void upload(e)} noValidate>
              <div className="grid gap-2">
                <Label htmlFor="template-file">Template file (JSON)</Label>
                <Input
                  id="template-file"
                  ref={fileInput}
                  type="file"
                  accept="application/json,.json"
                  onChange={() => setOutcome(undefined)}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="outline" disabled={busy}>
                  Upload to draft
                </Button>
                <Button
                  type="button"
                  disabled={busy || current.document === null}
                  onClick={() => void onPublish()}
                >
                  Publish
                </Button>
                {hasCurrent && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void onRevert()}
                  >
                    Revert changes
                  </Button>
                )}
                {current.document && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      current.document && download("visit-template-draft.json", current.document)
                    }
                  >
                    Download draft
                  </Button>
                )}
              </div>
            </form>
          </>
        )}
        {outcome && <OutcomeView outcome={outcome} onReload={reload} />}
      </CardContent>
    </Card>
  );
}

/** Project admin and Platform admin: the visit template of a project (tasks 1.4, 2.8, RFC-4). */
export function VisitTemplatePage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId/template" });
  const user = useApi().session.get()?.user;
  const [project] = useProjects([projectId]);
  const versions = useConfigVersions(projectId);
  const fetchVersion = useFetchConfigVersion(projectId);
  const [downloadError, setDownloadError] = useState<string>();
  const current = versions.data?.versions.find((v) => v.version === versions.data?.current_version);

  const onDownload = (version: number) =>
    fetchVersion(version).then(
      (v) => {
        setDownloadError(undefined);
        download(`visit-template-v${v.version}.json`, v.document);
      },
      (err: unknown) => setDownloadError(err instanceof ApiError ? err.message : CANNOT_REACH),
    );

  return (
    <>
      <Link
        to={user?.is_platform_admin && project?.data ? "/tenants/$tenantId" : "/projects"}
        params={project?.data ? { tenantId: project.data.tenant_id } : {}}
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Projects
      </Link>
      <PageTitle>{project?.data?.name ?? "Project"} · Visit template</PageTitle>
      <LoadState isPending={versions.isPending} error={versions.error} />
      {versions.data && (
        <p className="text-sm">
          {current
            ? `Current version: ${current.version}, published ${formatTime(current.published_at)}`
            : "Nothing is published yet."}
        </p>
      )}
      {user && canPublishConfig(user, projectId) && versions.data && (
        <DraftCard projectId={projectId} hasCurrent={versions.data.current_version !== null} />
      )}
      {versions.data && versions.data.versions.length > 0 && (
        <>
          <h2 className="text-lg font-semibold">History</h2>
          {downloadError && <Alert variant="destructive">{downloadError}</Alert>}
          <Table aria-label="Versions">
            <TableHeader>
              <TableRow>
                <TableHead>Version</TableHead>
                <TableHead>Published</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {versions.data.versions.map((v) => (
                <TableRow key={v.version}>
                  <TableCell className="font-medium">
                    {v.version}
                    {v.version === versions.data.current_version && " (current)"}
                  </TableCell>
                  <TableCell>{formatTime(v.published_at)}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="outline" size="sm" onClick={() => void onDownload(v.version)}>
                      Download JSON
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </>
  );
}
