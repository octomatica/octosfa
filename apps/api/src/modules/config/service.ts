// Visit-config versions and the draft they are published from (task 1.4; task 2.8, ADR-0028;
// RFC-0 «Версионирование», RFC-2 «Валидация»). Results are plain values; routes.ts turns them into
// HTTP responses.
import {
  type Catalog,
  type ConfigChange,
  checkPublication,
  configChanges,
  type PublishIssue,
  type VisitConfig,
} from "@sfa/config";
import type { AppDatabase, Transaction } from "@sfa/db";
import { currentLocale } from "../../i18n/index.ts";
import type { CurrentUser, OutdatedDevice } from "../auth/index.ts";
import { type AdminProjectScope, type AdminRole, currentConfigVersion } from "../projects/index.ts";
import {
  allDocuments,
  type DraftRow,
  getDraft,
  getVersion,
  getVersionById,
  insertVersion,
  listVersions,
  type VersionRow,
  writeDraft,
} from "./repository.ts";

export type { VersionRow };

/** The draft as the admin sees it; nobody saved it yet — the current version, revision 0. */
export interface DraftView {
  /** `null` — no draft and nothing published. */
  document: Record<string, unknown> | null;
  revision: number;
  savedAt: Date | null;
  savedBy: string | null;
}

export interface PublishedDraft {
  version: VersionRow;
  /** The version that was current before; `null` — the first publication. */
  previousVersion: number | null;
  /** Changes against `previousVersion`; `null` for the first version (ADR-0028 п. 8). */
  changes: ConfigChange[] | null;
  /** The draft after publication: the published document. */
  draft: DraftView;
  /**
   * Templates the active plan rules name but the new version does not have, with the number of
   * such rules (ADR-0039 п. 3): a warning, the publication is not refused.
   */
  planRulesWithoutTemplate: { templateKey: string; rules: number }[];
  /**
   * Devices in use in the project whose app does not understand the `schema_version` of the new
   * version (RFC-2 «Совместимость приложения», ADR-0044 п. 6): a warning, not a refusal.
   * `null` — the list could not be read; the version is published all the same.
   */
  outdatedDevices: OutdatedDevice[] | null;
  /** Why `outdatedDevices` is `null`, for the log. */
  outdatedDevicesError?: unknown;
}

export type Result<T> =
  | { ok: true; value: T }
  /** The project does not exist or is not visible to the user: one answer for both. */
  | { ok: false; reason: "not_found" }
  /** The user sees the project but may not edit and publish its template. */
  | { ok: false; reason: "forbidden" }
  /** The draft may not be published; the current version and the draft are unchanged. */
  | { ok: false; reason: "rejected"; issues: PublishIssue[] }
  /**
   * `draft_conflict` — the draft has another revision than the request is based on;
   * `nothing_published` — nothing to revert to. Nothing is changed; `draft` is the draft as it is.
   */
  | {
      ok: false;
      reason: "conflict";
      code: "draft_conflict" | "nothing_published";
      draft: DraftView;
    };

export interface VersionList {
  current: number | null;
  versions: VersionRow[];
}

/** Who edits the draft and publishes (task 1.4, ADR-0028 п. 9): Platform admin and Project admin. */
const PUBLISHERS: readonly AdminRole[] = ["platform_admin", "project_admin"];

/** Who reads the published versions: not the client observer — the visit builder is not theirs (ADR-0074 п. 1). */
const READERS: readonly AdminRole[] = ["platform_admin", "project_admin", "supervisor"];

export interface ConfigServiceDeps {
  appDb: AppDatabase;
  /** The user's scope in a project (`projects`). */
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  /** Names of the project catalog for the publication checks (`catalog`). */
  catalog(tx: Transaction, projectId: string): Promise<Catalog>;
  /** Active plan rules whose template is not among `keys` (`plans`, ADR-0039 п. 3). */
  planRulesWithoutTemplate(
    tx: Transaction,
    keys: readonly string[],
  ): Promise<{ templateKey: string; rules: number }[]>;
  /** Devices whose app does not understand `schemaVersion` (`auth`, ADR-0044 п. 6). */
  outdatedDevices(projectId: string, schemaVersion: number): Promise<OutdatedDevice[]>;
  now?: () => Date;
}

const notFound = { ok: false, reason: "not_found" } as const;
const forbidden = { ok: false, reason: "forbidden" } as const;

/** What a write to the draft sees under the lock of the project row. */
interface Locked {
  tx: Transaction;
  scope: AdminProjectScope;
  /** The current version with its document; `undefined` — nothing published. */
  current: (VersionRow & { document: unknown }) | undefined;
  draft: DraftView;
}

export class ConfigService {
  private readonly deps: ConfigServiceDeps;

  constructor(deps: ConfigServiceDeps) {
    this.deps = deps;
  }

  /** Runs `fn` with the project's context, or `not_found` if the user may not see the project. */
  private async inProject<T>(
    user: CurrentUser,
    projectId: string,
    fn: (tx: Transaction, scope: AdminProjectScope) => Promise<Result<T>>,
  ): Promise<Result<T>> {
    const scope = await this.deps.adminScope(user, projectId);
    if (!scope) return notFound;
    const ctx = { tenantId: scope.tenantId, projectId, userId: user.id };
    return this.deps.appDb.withContext(ctx, (tx) => fn(tx, scope));
  }

  /**
   * Runs `fn` for a publisher with the project row locked, so that writes to the draft and
   * publications of one project run one after another. A request based on another revision of the
   * draft than `revision` is a conflict, and `fn` is not called.
   */
  private editDraft<T>(
    user: CurrentUser,
    projectId: string,
    revision: number,
    fn: (locked: Locked) => Promise<Result<T>>,
  ): Promise<Result<T>> {
    return this.inProject(user, projectId, async (tx, scope) => {
      if (!PUBLISHERS.includes(scope.role)) return forbidden;
      const currentId = await currentConfigVersion.get(tx, projectId, { lock: true });
      // Under the wrong tenant (a bug in the checks) RLS hides the project.
      if (currentId === undefined) return notFound;
      const current = currentId === null ? undefined : await getVersionById(tx, currentId);
      const draft = draftView(await getDraft(tx, projectId), current);
      if (draft.revision !== revision) {
        return { ok: false, reason: "conflict", code: "draft_conflict", draft };
      }
      return fn({ tx, scope, current, draft });
    });
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  listVersions(user: CurrentUser, projectId: string): Promise<Result<VersionList>> {
    return this.inProject(user, projectId, async (tx, scope) => {
      if (!READERS.includes(scope.role)) return forbidden;
      const currentId = await currentConfigVersion.get(tx, projectId);
      if (currentId === undefined) return notFound;
      const versions = await listVersions(tx, projectId);
      const current = versions.find((v) => v.id === currentId)?.version ?? null;
      return { ok: true, value: { current, versions } };
    });
  }

  getVersion(
    user: CurrentUser,
    projectId: string,
    version: number,
  ): Promise<Result<VersionRow & { document: unknown }>> {
    return this.inProject(user, projectId, async (tx, scope) => {
      if (!READERS.includes(scope.role)) return forbidden;
      const row = await getVersion(tx, projectId, version);
      return row ? { ok: true, value: row } : notFound;
    });
  }

  /** The draft of the project (export of the draft, ADR-0028 п. 6). */
  getDraft(user: CurrentUser, projectId: string): Promise<Result<DraftView>> {
    return this.inProject(user, projectId, async (tx, scope) => {
      if (!PUBLISHERS.includes(scope.role)) return forbidden;
      const currentId = await currentConfigVersion.get(tx, projectId);
      if (currentId === undefined) return notFound;
      const current = currentId === null ? undefined : await getVersionById(tx, currentId);
      return { ok: true, value: draftView(await getDraft(tx, projectId), current) };
    });
  }

  /**
   * Saves `document` as the draft if the draft is still at `revision` (ADR-0028 п. 1). Only the
   * shape is checked (a JSON object, by the route): a draft in the middle of editing is incomplete.
   */
  saveDraft(
    user: CurrentUser,
    projectId: string,
    revision: number,
    document: Record<string, unknown>,
  ): Promise<Result<DraftView>> {
    return this.editDraft(user, projectId, revision, async ({ tx, scope, draft }) => {
      const row = await this.write(tx, scope, user, projectId, document, draft.revision + 1);
      return { ok: true, value: draftView(row, undefined) };
    });
  }

  /** «Отменить изменения»: the draft becomes the current version (ADR-0028 п. 3). */
  revertDraft(user: CurrentUser, projectId: string, revision: number): Promise<Result<DraftView>> {
    return this.editDraft(user, projectId, revision, async ({ tx, scope, current, draft }) => {
      if (!current) return { ok: false, reason: "conflict", code: "nothing_published", draft };
      const row = await this.write(
        tx,
        scope,
        user,
        projectId,
        current.document,
        draft.revision + 1,
      );
      return { ok: true, value: draftView(row, undefined) };
    });
  }

  /**
   * Publishes the saved draft at `revision` as the next version of the project and makes it current
   * (ADR-0028 п. 5). The server sets `config_version` and `published_at` of the document; the draft
   * becomes the published document.
   */
  async publishDraft(
    user: CurrentUser,
    projectId: string,
    revision: number,
  ): Promise<Result<PublishedDraft>> {
    const result = await this.publish(user, projectId, revision);
    if (!result.ok) return result;
    const { schemaVersion, ...value } = result.value;
    // After the commit: the devices live in the `auth` pool, outside the project transaction. The
    // version is published already, so a failure here only loses the warning, never the answer:
    // a retry with the same revision would get 409 and leave the admin guessing.
    try {
      const outdatedDevices = await this.deps.outdatedDevices(projectId, schemaVersion);
      return { ok: true, value: { ...value, outdatedDevices } };
    } catch (error) {
      return { ok: true, value: { ...value, outdatedDevices: null, outdatedDevicesError: error } };
    }
  }

  private publish(
    user: CurrentUser,
    projectId: string,
    revision: number,
  ): Promise<
    Result<
      Omit<PublishedDraft, "outdatedDevices" | "outdatedDevicesError"> & { schemaVersion: number }
    >
  > {
    return this.editDraft(user, projectId, revision, async ({ tx, scope, current, draft }) => {
      const previous = (await allDocuments(tx, projectId)).map((v) => ({
        version: v.version,
        // Stored documents passed these checks when they were published.
        config: v.document as VisitConfig,
      }));
      const version = Math.max(0, ...previous.map((v) => v.version)) + 1;
      const publishedAt = this.now();
      const stamped = draft.document && {
        ...draft.document,
        config_version: version,
        published_at: publishedAt.toISOString(),
      };
      const check = checkPublication(stamped, previous, {
        catalog: await this.deps.catalog(tx, projectId),
        locale: currentLocale(),
      });
      if (!check.ok) return { ok: false, reason: "rejected", issues: check.issues };
      const row = await insertVersion(tx, {
        tenantId: scope.tenantId,
        projectId,
        version,
        // Stored with the defaults of the schema filled in: what the app reads is explicit.
        document: check.config,
        publishedAt,
        publishedBy: user.id,
      });
      await currentConfigVersion.set(tx, projectId, row.id);
      const saved = await this.write(tx, scope, user, projectId, check.config, draft.revision + 1);
      return {
        ok: true,
        value: {
          version: row,
          previousVersion: current?.version ?? null,
          changes: current ? configChanges(current.document as VisitConfig, check.config) : null,
          draft: draftView(saved, undefined),
          planRulesWithoutTemplate: await this.deps.planRulesWithoutTemplate(
            tx,
            check.config.templates.map((t) => t.key),
          ),
          schemaVersion: check.config.schema_version,
        },
      };
    });
  }

  private write(
    tx: Transaction,
    scope: AdminProjectScope,
    user: CurrentUser,
    projectId: string,
    document: unknown,
    revision: number,
  ): Promise<DraftRow> {
    return writeDraft(tx, {
      tenantId: scope.tenantId,
      projectId,
      document,
      revision,
      savedAt: this.now(),
      savedBy: user.id,
    });
  }
}

/** The saved draft, or the current version (revision 0) while nobody has saved one. */
function draftView(
  row: DraftRow | undefined,
  current: { document: unknown } | undefined,
): DraftView {
  if (row) {
    return {
      document: row.document as Record<string, unknown>,
      revision: row.revision,
      savedAt: row.savedAt,
      savedBy: row.savedBy,
    };
  }
  return {
    document: (current?.document as Record<string, unknown> | undefined) ?? null,
    revision: 0,
    savedAt: null,
    savedBy: null,
  };
}
