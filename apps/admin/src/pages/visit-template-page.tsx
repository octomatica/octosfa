import { Link, useParams } from "@tanstack/react-router";
import { type FormEvent, useRef, useState } from "react";
import { BuilderIcon, DownloadIcon, ImportIcon, PublishIcon, RevertIcon } from "@/components/icons";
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
  type ConfigDraft,
  download,
  failure,
  formatTime,
  type Outcome,
  OutcomeView,
  publishedOutcome,
  readJsonObject,
} from "@/features/draft-outcome";
import {
  useConfigDraft,
  useConfigVersions,
  useDraftActions,
  useFetchConfigVersion,
  useProjects,
} from "@/features/queries";
import { t, useT } from "@/i18n";
import { canPublishConfig } from "@/lib/access";
import { useApi } from "@/lib/api-context";
import { ApiError, cannotReach } from "@/lib/errors";
import { LoadState, PageTitle } from "./app-layout";

function draftStatus(draft: ConfigDraft, hasCurrent: boolean): string {
  const m = t().template;
  if (draft.saved_at) return m.draftSaved(formatTime(draft.saved_at));
  return hasCurrent ? m.draftIsCurrent : m.draftEmpty;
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
  const m = useT().template;

  async function upload(event: FormEvent) {
    event.preventDefault();
    if (!current) return;
    const file = fileInput.current?.files?.[0];
    if (!file) {
      setOutcome({ kind: "error", message: m.chooseFile });
      return;
    }
    const read = await readJsonObject(file);
    if ("error" in read) {
      setOutcome({ kind: "error", message: read.error });
      return;
    }
    const mine = read.document;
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
      await publish
        .mutateAsync(current.revision)
        .then(publishedOutcome, (err: unknown) => failure(err, undefined, document)),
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
        <CardTitle>{m.draft}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <LoadState isPending={draft.isPending} error={draft.error} />
        {current && (
          <>
            <p className="text-sm">{draftStatus(current, hasCurrent)}</p>
            <form className="grid gap-4" onSubmit={(e) => void upload(e)} noValidate>
              <div className="grid gap-2">
                <Label htmlFor="template-file">{m.file}</Label>
                <div className="flex gap-2">
                  <Input
                    id="template-file"
                    ref={fileInput}
                    type="file"
                    accept="application/json,.json"
                    onChange={() => setOutcome(undefined)}
                  />
                  <Button type="submit" variant="outline" disabled={busy}>
                    <ImportIcon className="size-4" />
                    {m.upload}
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="outline">
                  <Link to="/projects/$projectId/builder" params={{ projectId }}>
                    <BuilderIcon className="size-4" />
                    {m.openBuilder}
                  </Link>
                </Button>
                <Button
                  type="button"
                  disabled={busy || current.document === null}
                  onClick={() => void onPublish()}
                >
                  <PublishIcon className="size-4" />
                  {m.publish}
                </Button>
                {hasCurrent && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void onRevert()}
                  >
                    <RevertIcon className="size-4" />
                    {m.revert}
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
                    <DownloadIcon className="size-4" />
                    {m.downloadDraft}
                  </Button>
                )}
              </div>
            </form>
          </>
        )}
        {outcome && <OutcomeView outcome={outcome} projectId={projectId} onReload={reload} />}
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
  const m = useT().template;

  const onDownload = (version: number) =>
    fetchVersion(version).then(
      (v) => {
        setDownloadError(undefined);
        download(`visit-template-v${v.version}.json`, v.document);
      },
      (err: unknown) => setDownloadError(err instanceof ApiError ? err.message : cannotReach()),
    );

  return (
    <>
      <PageTitle>{m.title(project?.data?.name)}</PageTitle>
      <LoadState isPending={versions.isPending} error={versions.error} />
      {versions.data && (
        <p className="text-sm">
          {current
            ? m.current(current.version, formatTime(current.published_at))
            : m.nothingPublished}
        </p>
      )}
      {user && canPublishConfig(user, projectId) && versions.data && (
        <DraftCard projectId={projectId} hasCurrent={versions.data.current_version !== null} />
      )}
      {versions.data && versions.data.versions.length > 0 && (
        <>
          <h2 className="text-xl font-semibold">{m.history}</h2>
          {downloadError && <Alert variant="destructive">{downloadError}</Alert>}
          <Table aria-label={m.versions}>
            <TableHeader>
              <TableRow>
                <TableHead>{m.version}</TableHead>
                <TableHead>{m.published}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {versions.data.versions.map((v) => (
                <TableRow key={v.version}>
                  <TableCell className="font-medium">
                    {v.version}
                    {v.version === versions.data.current_version && m.currentMark}
                  </TableCell>
                  <TableCell>{formatTime(v.published_at)}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="outline" size="sm" onClick={() => void onDownload(v.version)}>
                      <DownloadIcon className="size-4" />
                      {m.downloadJson}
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
