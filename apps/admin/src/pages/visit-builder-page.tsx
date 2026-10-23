// Visit builder (task 2.9, RFC-4 «Конструктор визита»): Project admin and Platform admin edit the
// draft of the visit template (ADR-0028) — structure on the left, the editor of the selected node in
// the middle with the condition editor, the preview in a phone frame on the right (task 2.10). The
// draft saves itself.
import type { VisitConfig } from "@sfa/config";
import { Link, useParams } from "@tanstack/react-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { DownloadIcon, ImportIcon, PublishIcon, RevertIcon } from "@/components/icons";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { autosave, type SaveStatus, useAutosave } from "@/features/builder/autosave";
import { BuilderContext, type BuilderState, type ProductList } from "@/features/builder/context";
import { NodeEditor } from "@/features/builder/editor";
import { Preview } from "@/features/builder/preview";
import { Structure } from "@/features/builder/structure";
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
  useAutosaveDraft,
  useBuilderOutlets,
  useBuilderProducts,
  useConfigDraft,
  useConfigVersionDocuments,
  useConfigVersions,
  useDraftActions,
  useProductLists,
  useProjects,
} from "@/features/queries";
import { t, useT } from "@/i18n";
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
import { looseConfig } from "@/lib/builder/loose-config";
import {
  type Outlet,
  type ProjectProduct,
  projectCatalog,
  usedAttributes,
  withUsed,
} from "@/lib/builder/preview";
import { type BrokenReference, newBrokenReferences } from "@/lib/condition-editor";
import { ApiError, cannotReach } from "@/lib/errors";
import { LoadState, PageTitle } from "./app-layout";

export { autosave };

function statusText(status: SaveStatus, draft: ConfigDraft): string {
  const texts = t();
  const b = texts.builder;
  switch (status.kind) {
    case "saved":
      return draft.saved_at ? b.allSaved : b.noChanges;
    case "pending":
      return b.unsaved;
    case "saving":
      return texts.common.saving;
    case "error":
      return texts.common.couldNotSave(
        status.error instanceof ApiError ? status.error.message : cannotReach(),
      );
    case "conflict":
      return b.notSaved;
  }
}

/** A drag or a deletion that broke «only backwards» references, and the draft before it. */
interface Broken {
  refs: BrokenReference[];
  before: BuilderDoc;
  /** The draft right after the change. */
  after: BuilderDoc;
  /** The draft changed again since: «Undo» would drop those edits, so it is not offered. */
  stale: boolean;
}

/** {@link newBrokenReferences} of a change; a draft the checks cannot read breaks nothing here. */
function brokenBy(before: BuilderDoc, after: BuilderDoc): BrokenReference[] {
  try {
    return newBrokenReferences(looseConfig(before), looseConfig(after));
  } catch {
    return [];
  }
}

/** Label of the block or question `key` of the template at `path`. */
function labelAt(config: VisitConfig, path: string, key: string): string {
  const template = config.templates[Number(path.split(".")[1])];
  for (const block of template?.blocks ?? []) {
    if (block.key === key) return block.title || key;
    for (const q of block.questions) if (q.key === key) return q.label || key;
  }
  return key;
}

function BrokenWarning({
  broken,
  config,
  onSelect,
  onUndo,
  onKeep,
}: {
  broken: Broken;
  config: VisitConfig;
  onSelect: (path: string) => void;
  onUndo: () => void;
  onKeep: () => void;
}) {
  const b = useT().builder;
  return (
    <Alert variant="destructive" aria-label={b.brokenConditions}>
      <p className="font-medium">{b.breaks}</p>
      <ul className="my-2 grid gap-1">
        {broken.refs.map((r) => (
          <li key={r.path}>
            <Button
              type="button"
              variant="link"
              className="h-auto p-0 text-left text-destructive"
              onClick={() => onSelect(r.path)}
            >
              {b.reads(
                labelAt(config, r.path, r.owner),
                labelAt(config, r.path, r.question),
                b.broken[r.code] ?? b.mayNotRead,
              )}
            </Button>
          </li>
        ))}
      </ul>
      {broken.stale && <p className="mb-2 text-xs">{b.staleDraft}</p>}
      <div className="flex gap-2">
        {!broken.stale && (
          <Button type="button" size="sm" variant="outline" onClick={onUndo}>
            <RevertIcon className="size-4" />
            {b.undo}
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" onClick={onKeep}>
          {b.keep}
        </Button>
      </div>
    </Alert>
  );
}

interface BuilderProps {
  projectId: string;
  draft: ConfigDraft;
  published: PublishedKeys;
  lists: readonly ProductList[];
  /** Outlets and SKU of the project for the condition editor and the preview. */
  outlets: readonly Outlet[];
  products: readonly ProjectProduct[];
  hasCurrent: boolean;
  outcome: Outcome | undefined;
  setOutcome: (outcome: Outcome | undefined) => void;
  /** Reads the draft again and starts over from it. */
  reload: () => Promise<void>;
}

function Builder(props: BuilderProps) {
  const { projectId, draft, published, lists, outlets, products, hasCurrent } = props;
  const { outcome, setOutcome, reload } = props;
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

  const [broken, setBroken] = useState<Broken>();
  const edit = useCallback(
    (change: (d: BuilderDoc) => BuilderDoc) => {
      const current = docRef.current;
      if (!current) return;
      const next = change(current);
      if (next === current) return;
      docRef.current = next;
      setDoc(next);
      // Another edit after a broken change: «Undo» would drop it, so it goes away.
      setBroken((b) => (b && !b.stale && b.after !== next ? { ...b, stale: true } : b));
      saver.schedule(toDocument(next));
    },
    [saver.schedule],
  );
  const restructure = useCallback(
    (change: (d: BuilderDoc) => BuilderDoc) => {
      const before = docRef.current;
      edit(change);
      const after = docRef.current;
      if (!before || !after || after === before) return;
      const refs = brokenBy(before, after);
      setBroken(refs.length > 0 ? { refs, before, after, stale: false } : undefined);
    },
    [edit],
  );
  const config = useMemo(() => (doc ? looseConfig(doc) : undefined), [doc]);
  // The rows are read once; the names the draft uses change with it (compared by value).
  const rows = useMemo(() => projectCatalog(outlets, products), [outlets, products]);
  const used = JSON.stringify(config ? usedAttributes(config) : { outlet: [], product: [] });
  const catalog = useMemo(() => withUsed(rows, JSON.parse(used)), [rows, used]);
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
        publish
          .mutateAsync(revision)
          .then(publishedOutcome, (err: unknown) => failure(err, undefined, document)),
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
  const texts = useT();
  const b = texts.builder;

  const state: BuilderState | null =
    doc && config
      ? {
          doc,
          edit,
          add,
          restructure,
          published,
          lists,
          selected,
          select: setSelected,
          config,
          catalog,
          projectId,
        }
      : null;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <p
          role="status"
          aria-label={b.saveStatus}
          className="mr-auto text-sm text-muted-foreground"
        >
          {statusText(saver.status, draft)}
          {saver.status.kind === "error" && (
            <Button
              type="button"
              variant="link"
              size="sm"
              onClick={() => void saver.retry()}
              className="h-auto py-0"
            >
              {b.retry}
            </Button>
          )}
        </p>
        <Button type="button" disabled={busy || !doc} onClick={() => void onPublish()}>
          <PublishIcon className="size-4" />
          {texts.template.publish}
        </Button>
        {hasCurrent && (
          <Button type="button" variant="outline" disabled={busy} onClick={() => void onRevert()}>
            <RevertIcon className="size-4" />
            {texts.template.revert}
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => fileInput.current?.click()}
        >
          <ImportIcon className="size-4" />
          {b.importJson}
        </Button>
        <input
          ref={fileInput}
          type="file"
          className="hidden"
          aria-label={texts.template.file}
          accept="application/json,.json"
          onChange={(e) => void onImport(e.target.files?.[0])}
        />
        <Button type="button" variant="outline" onClick={onExport}>
          <DownloadIcon className="size-4" />
          {b.exportJson}
        </Button>
      </div>
      {shown && (
        <OutcomeView
          outcome={shown}
          projectId={projectId}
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
      {broken && config && (
        <BrokenWarning
          broken={broken}
          config={config}
          onSelect={(path) => {
            const id = doc && nodeAtPath(doc, path);
            if (id) setSelected(id);
          }}
          onUndo={() => {
            edit(() => broken.before);
            setBroken(undefined);
          }}
          onKeep={() => setBroken(undefined)}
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
            <section
              aria-label={b.editor}
              className="grid content-start gap-6 rounded-lg border p-4"
            >
              <h2 className="text-sm font-semibold">{b.editor}</h2>
              <NodeEditor />
            </section>
            <aside
              aria-label={b.preview}
              className="grid content-start gap-2 rounded-lg border p-4"
            >
              <h2 className="text-sm font-semibold">{b.preview}</h2>
              <Preview />
            </aside>
          </fieldset>
        </BuilderContext.Provider>
      ) : (
        <Alert variant="destructive">{b.cannotOpen}</Alert>
      )}
    </>
  );
}

const NONE: never[] = [];

/** Project admin and Platform admin: the visit builder of a project (task 2.9). */
export function VisitBuilderPage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId/builder" });
  const user = useApi().session.get()?.user;
  const allowed = user !== undefined && canPublishConfig(user, projectId);
  const [project] = useProjects([projectId]);
  const versions = useConfigVersions(projectId);
  const draft = useConfigDraft(projectId, allowed);
  const lists = useProductLists(projectId);
  // Not waited for: the builder opens without them, the editor and the preview fill in.
  const outlets = useBuilderOutlets(projectId);
  const products = useBuilderProducts(projectId);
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
  const b = useT().builder;
  return (
    <>
      <Link
        to="/projects/$projectId/template"
        params={{ projectId }}
        className="text-sm text-muted-foreground hover:underline"
      >
        {b.back}
      </Link>
      <PageTitle>{b.title(project?.data?.name)}</PageTitle>
      {!allowed ? (
        <Alert>{b.notAllowed}</Alert>
      ) : (
        <>
          <LoadState
            isPending={!ready && !draft.error && !versions.error && !lists.error && !documentsError}
            error={draft.error ?? versions.error ?? lists.error ?? documentsError}
          />
          {versions.data && (
            <p className="text-sm">{current ? b.current(current) : b.nothingPublished}</p>
          )}
          {ready && draft.data && (
            <Builder
              key={loadKey}
              projectId={projectId}
              draft={draft.data}
              published={published}
              lists={lists.data ?? []}
              outlets={outlets.data ?? NONE}
              products={products.data ?? NONE}
              hasCurrent={current !== null && current !== undefined}
              outcome={outcome}
              setOutcome={setOutcome}
              reload={reload}
            />
          )}
          {draft.data?.saved_at && (
            <p className="text-xs text-muted-foreground">
              {b.lastSaved(formatTime(draft.data.saved_at))}
            </p>
          )}
        </>
      )}
    </>
  );
}
