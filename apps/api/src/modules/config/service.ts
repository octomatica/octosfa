// Publication of visit configs (task 1.4, RFC-0 «Версионирование», RFC-2 «Валидация»).
// Results are plain values; routes.ts turns them into HTTP responses.
import { checkPublication, type PublishIssue, type VisitConfig } from "@sfa/config";
import type { AppDatabase, Transaction } from "@sfa/db";
import type { CurrentUser } from "../auth/index.ts";
import { type AdminProjectScope, type AdminRole, currentConfigVersion } from "../projects/index.ts";
import {
  allDocuments,
  getVersion,
  insertVersion,
  listVersions,
  type VersionRow,
} from "./repository.ts";

export type { VersionRow };

export type Result<T> =
  | { ok: true; value: T }
  /** The project does not exist or is not visible to the user: one answer for both. */
  | { ok: false; reason: "not_found" }
  /** The user sees the project but may not publish. */
  | { ok: false; reason: "forbidden" }
  /** The document may not be published; the current version is unchanged. */
  | { ok: false; reason: "rejected"; issues: PublishIssue[] };

export interface VersionList {
  current: number | null;
  versions: VersionRow[];
}

/** Who publishes (task 1.4): Platform admin and Project admin of the project. */
const PUBLISHERS: readonly AdminRole[] = ["platform_admin", "project_admin"];

export interface ConfigServiceDeps {
  appDb: AppDatabase;
  /** The user's scope in a project (`projects`). */
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  now?: () => Date;
}

const notFound = { ok: false, reason: "not_found" } as const;
const forbidden = { ok: false, reason: "forbidden" } as const;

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

  listVersions(user: CurrentUser, projectId: string): Promise<Result<VersionList>> {
    return this.inProject(user, projectId, async (tx) => {
      // Under the wrong tenant (a bug in the checks) RLS hides the project: 404, not an empty list.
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
    return this.inProject(user, projectId, async (tx) => {
      const row = await getVersion(tx, projectId, version);
      return row ? { ok: true, value: row } : notFound;
    });
  }

  /**
   * Publishes `document` as the next version of the project and makes it current. The server sets
   * `config_version` and `published_at` of the document; whatever the file had there is replaced.
   * Publications of one project run one after another (the project row is locked).
   */
  publish(user: CurrentUser, projectId: string, document: unknown): Promise<Result<VersionRow>> {
    return this.inProject(user, projectId, async (tx, scope) => {
      if (!PUBLISHERS.includes(scope.role)) return forbidden;
      if ((await currentConfigVersion.get(tx, projectId, { lock: true })) === undefined) {
        return notFound;
      }
      const previous = (await allDocuments(tx, projectId)).map((v) => ({
        version: v.version,
        // Stored documents passed these checks when they were published.
        config: v.document as VisitConfig,
      }));
      const version = Math.max(0, ...previous.map((v) => v.version)) + 1;
      const publishedAt = this.deps.now?.() ?? new Date();
      const stamped = isObject(document)
        ? { ...document, config_version: version, published_at: publishedAt.toISOString() }
        : document;
      const check = checkPublication(stamped, previous);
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
      return { ok: true, value: row };
    });
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
