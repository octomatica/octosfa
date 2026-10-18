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
  useConfigVersions,
  useFetchConfigVersion,
  useProjects,
  usePublishConfig,
} from "@/features/queries";
import { canPublishConfig } from "@/lib/access";
import { useApi } from "@/lib/api-context";
import { ApiError, CANNOT_REACH } from "@/lib/errors";
import { LoadState, PageTitle } from "./app-layout";

type PublishIssue = components["schemas"]["PublishIssue"];

/** Outcome of the last upload: the issues of a refused file, or the version it became. */
type Outcome =
  | { kind: "published"; version: number }
  | { kind: "issues"; issues: PublishIssue[]; document: unknown }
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

function UploadForm({
  onPublish,
}: {
  onPublish: (document: Record<string, unknown>) => Promise<Outcome>;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [outcome, setOutcome] = useState<Outcome>();
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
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
    setBusy(true);
    setOutcome(await onPublish(document as Record<string, unknown>));
    setBusy(false);
  }

  return (
    <form className="grid gap-4" onSubmit={(e) => void submit(e)} noValidate>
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
      <div>
        <Button type="submit" disabled={busy}>
          Publish
        </Button>
      </div>
      {outcome?.kind === "published" && (
        <Alert>Published version {outcome.version}. It is now the current version.</Alert>
      )}
      {outcome?.kind === "error" && <Alert variant="destructive">{outcome.message}</Alert>}
      {outcome?.kind === "issues" && (
        <Alert variant="destructive" className="grid gap-2">
          <p>The file was not published; the current version is unchanged.</p>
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
      )}
    </form>
  );
}

/** Project admin and Platform admin: the visit template of a project (task 1.4, RFC-4). */
export function VisitTemplatePage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId/template" });
  const user = useApi().session.get()?.user;
  const [project] = useProjects([projectId]);
  const versions = useConfigVersions(projectId);
  const publish = usePublishConfig(projectId);
  const fetchVersion = useFetchConfigVersion(projectId);
  const [downloadError, setDownloadError] = useState<string>();
  const current = versions.data?.versions.find((v) => v.version === versions.data?.current_version);

  const onPublish = (document: Record<string, unknown>): Promise<Outcome> =>
    publish.mutateAsync(document).then(
      (v): Outcome => ({ kind: "published", version: v.version }),
      (err: unknown): Outcome => {
        if (err instanceof ApiError && err.status === 422) {
          const { issues } = err.body as components["schemas"]["PublishRejected"];
          return { kind: "issues", issues, document };
        }
        return { kind: "error", message: err instanceof ApiError ? err.message : CANNOT_REACH };
      },
    );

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
      {user && canPublishConfig(user, projectId) && (
        <Card>
          <CardHeader>
            <CardTitle>Publish a new version</CardTitle>
          </CardHeader>
          <CardContent>
            <UploadForm onPublish={onPublish} />
          </CardContent>
        </Card>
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
