// Visit builder (task 2.9, RFC-4 «Конструктор визита»): Project admin and Platform admin edit the
// draft of the visit template (ADR-0028) — structure on the left, the editor of the selected node in
// the middle, a place for the preview on the right (task 2.10). The draft saves itself.
import { Link, useParams } from "@tanstack/react-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { autosave, type SaveStatus, useAutosave } from "@/features/builder/autosave";
import { BuilderContext, type BuilderState, type ProductList } from "@/features/builder/context";
import { NodeEditor } from "@/features/builder/editor";
import { Structure } from "@/features/builder/structure";
import {
  type ConfigDraft,
  download,
  failure,
  formatTime,
  type Outcome,
  OutcomeView,
  readJsonObject,
} from "@/features/draft-outcome";
import {
  useAutosaveDraft,
  useConfigDraft,
  useConfigVersionDocuments,
  useConfigVersions,
  useDraftActions,
  useProductLists,
  useProjects,
} from "@/features/queries";
import { canPublishConfig } from "@/lib/access";
import { useApi } from "@/lib/api-context";
import {
  type Added,
  type BuilderDoc,
  fromDocument,
  nodeAtPath,
  toDocument,
} from "@/lib/builder/document";
import { type PublishedKeys, publishedKeys } from "@/lib/builder/keys";
import { ApiError, CANNOT_REACH } from "@/lib/errors";
import { LoadState, PageTitle } from "./app-layout";

export { autosave };

function statusText(status: SaveStatus, draft: ConfigDraft): string {
  switch (status.kind) {
    case "saved":
      return draft.saved_at ? "All changes saved." : "No changes yet.";
    case "pending":
      return "Unsaved changes…";
    case "saving":
      return "Saving…";
    case "error":
      return `Could not save: ${status.error instanceof ApiError ? status.error.message : CANNOT_REACH}`;
    case "conflict":
      return "Not saved.";
  }
}

interface BuilderProps {
  projectId: string;
  draft: ConfigDraft;
  published: PublishedKeys;
  lists: readonly ProductList[];
  hasCurrent: boolean;
  outcome: Outcome | undefined;
  setOutcome: (outcome: Outcome | undefined) => void;
  /** Reads the draft again and starts over from it. */
  reload: () => Promise<void>;
}

function Builder(props: BuilderProps) {
  const { projectId, draft, published, lists, hasCurrent, outcome, setOutcome, reload } = props;
  const [initial] = useState(() => fromDocument(draft.document));
  const [doc, setDoc] = useState<BuilderDoc | undefined>(initial);
  const docRef = useRef(doc);
  const [selected, setSelected] = useState<string | undefined>(initial?.templates[0]?.id);
  const autosaveDraft = useAutosaveDraft(projectId);
  const { revert, publish, save } = useDraftActions(projectId);
  const saver = useAutosave(draft.revision, autosaveDraft.mutateAsync);
  const fileInput = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false);
  const conflict = saver.status.kind === "conflict";
  const busy = working || conflict || outcome?.kind === "conflict";

  const edit = useCallback(
    (change: (d: BuilderDoc) => BuilderDoc) => {
      const current = docRef.current;
      if (!current) return;
      const next = change(current);
      if (next === current) return;
      docRef.current = next;
      setDoc(next);
      saver.schedule(toDocument(next));
    },
    [saver.schedule],
  );
  const add = useCallback(
    (operation: (d: BuilderDoc) => Added) => {
      let id = "";
      edit((d) => {
        const added = operation(d);
        id = added.id;
        return added.doc;
      });
      if (id) setSelected(id);
    },
    [edit],
  );

  /** Runs an action on the saved draft: pending edits are saved first. */
  async function act(action: (revision: number) => Promise<Outcome>, thenReload: boolean) {
    setWorking(true);
    setOutcome(undefined);
    try {
      const revision = await saver.flush();
      if (revision === undefined) return;
      const result = await action(revision);
      setOutcome(result);
      if (thenReload && result.kind !== "issues" && result.kind !== "error") await reload();
    } finally {
      setWorking(false);
    }
  }

  const onPublish = () => {
    const document = docRef.current ? toDocument(docRef.current) : draft.document;
    return act(
      (revision) =>
        publish.mutateAsync(revision).then(
          (v): Outcome => ({ kind: "published", version: v.version, changes: v.changes }),
          (err: unknown) => failure(err, undefined, document),
        ),
      true,
    );
  };

  const onRevert = () =>
    act(
      (revision) =>
        revert.mutateAsync(revision).then(
          (): Outcome => ({ kind: "reverted" }),
          (err: unknown) => failure(err),
        ),
      true,
    );

  async function onImport(file: File | undefined) {
    if (!file) return;
    const read = await readJsonObject(file);
    if (fileInput.current) fileInput.current.value = "";
    if ("error" in read) {
      setOutcome({ kind: "error", message: read.error });
      return;
    }
    await act(
      (revision) =>
        save.mutateAsync({ revision, document: read.document }).then(
          (): Outcome => ({ kind: "uploaded" }),
          (err: unknown) => failure(err, read.document),
        ),
      true,
    );
  }

  const onExport = () =>
    download(
      "visit-template-draft.json",
      docRef.current ? toDocument(docRef.current) : draft.document,
    );

  const shown: Outcome | undefined =
    saver.status.kind === "conflict"
      ? (failure(saver.status.error, saver.status.mine) as Outcome)
      : outcome;

  const state: BuilderState | null = doc
    ? { doc, edit, add, published, lists, selected, select: setSelected }
    : null;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" aria-label="Save status" className="mr-auto text-sm text-muted-foreground">
          {statusText(saver.status, draft)}
          {saver.status.kind === "error" && (
            <Button
              type="button"
              variant="link"
              size="sm"
              onClick={() => void saver.retry()}
              className="h-auto py-0"
            >
              Retry
            </Button>
          )}
        </p>
        <Button type="button" disabled={busy || !doc} onClick={() => void onPublish()}>
          Publish
        </Button>
        {hasCurrent && (
          <Button type="button" variant="outline" disabled={busy} onClick={() => void onRevert()}>
            Revert changes
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => fileInput.current?.click()}
        >
          Import JSON
        </Button>
        <input
          ref={fileInput}
          type="file"
          className="hidden"
          aria-label="Template file (JSON)"
          accept="application/json,.json"
          onChange={(e) => void onImport(e.target.files?.[0])}
        />
        <Button type="button" variant="outline" onClick={onExport}>
          Export JSON
        </Button>
      </div>
      {shown && (
        <OutcomeView
          outcome={shown}
          onReload={() => {
            setOutcome(undefined);
            void reload();
          }}
          onIssue={(path: string) => {
            const id = doc && nodeAtPath(doc, path);
            if (id) setSelected(id);
          }}
        />
      )}
      {state ? (
        <BuilderContext.Provider value={state}>
          <fieldset
            disabled={busy}
            className="grid min-w-[1232px] grid-cols-[280px_minmax(0,1fr)_390px] items-start gap-6"
          >
            <div className="rounded-lg border p-3">
              <Structure />
            </div>
            <section aria-label="Editor" className="grid content-start gap-6 rounded-lg border p-4">
              <h2 className="text-sm font-semibold">Editor</h2>
              <NodeEditor />
            </section>
            {/* Column «Preview» of RFC-4: the visit in a phone frame comes with task 2.10. */}
            <aside aria-label="Preview" className="grid content-start gap-2 rounded-lg border p-4">
              <h2 className="text-sm font-semibold">Preview</h2>
              <p className="text-sm text-muted-foreground">
                The visit preview comes with the condition editor.
              </p>
            </aside>
          </fieldset>
        </BuilderContext.Provider>
      ) : (
        <Alert variant="destructive">
          The draft is not a visit template the builder can open. Export it, fix the JSON file and
          import it, or revert the changes.
        </Alert>
      )}
    </>
  );
}

/** Project admin and Platform admin: the visit builder of a project (task 2.9). */
export function VisitBuilderPage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId/builder" });
  const user = useApi().session.get()?.user;
  const allowed = user !== undefined && canPublishConfig(user, projectId);
  const [project] = useProjects([projectId]);
  const versions = useConfigVersions(projectId);
  const draft = useConfigDraft(projectId, allowed);
  const lists = useProductLists(projectId);
  const numbers = useMemo(
    () => versions.data?.versions.map((v) => v.version) ?? [],
    [versions.data],
  );
  const documents = useConfigVersionDocuments(projectId, numbers);
  const documentsReady = documents.every((d) => d.data !== undefined);
  const documentsError = documents.find((d) => d.error)?.error ?? null;
  // A few versions per project: cheap to recompute on every render.
  const published = publishedKeys(documents.map((d) => d.data));
  const [loadKey, setLoadKey] = useState(0);
  const [outcome, setOutcome] = useState<Outcome>();
  const reload = useCallback(async () => {
    await draft.refetch();
    setLoadKey((k) => k + 1);
  }, [draft.refetch]);

  const ready = draft.data && versions.data && lists.data && documentsReady;
  const current = versions.data?.current_version;
  return (
    <>
      <Link
        to="/projects/$projectId/template"
        params={{ projectId }}
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Visit template
      </Link>
      <PageTitle>{project?.data?.name ?? "Project"} · Visit builder</PageTitle>
      {!allowed ? (
        <Alert>Only Platform admin and the Project admin edit the visit template.</Alert>
      ) : (
        <>
          <LoadState
            isPending={!ready && !draft.error && !versions.error && !lists.error && !documentsError}
            error={draft.error ?? versions.error ?? lists.error ?? documentsError}
          />
          {versions.data && (
            <p className="text-sm">
              {current
                ? `Current version: ${current}. Changes go to the draft until you publish them.`
                : "Nothing is published yet. Changes go to the draft until you publish them."}
            </p>
          )}
          {ready && draft.data && (
            <Builder
              key={loadKey}
              projectId={projectId}
              draft={draft.data}
              published={published}
              lists={lists.data ?? []}
              hasCurrent={current !== null && current !== undefined}
              outcome={outcome}
              setOutcome={setOutcome}
              reload={reload}
            />
          )}
          {draft.data?.saved_at && (
            <p className="text-xs text-muted-foreground">
              Draft last saved {formatTime(draft.data.saved_at)}.
            </p>
          )}
        </>
      )}
    </>
  );
}
