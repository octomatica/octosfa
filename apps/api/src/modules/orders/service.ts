// Directories of field orders in the admin (task O.4, ADR-0130): import files and lists. Who may
// call: Platform admin and the Project admin of the project, as for outlets and SKU; observer and
// supervisor — 403, a project the user does not see — 404. Results are plain values; routes.ts
// turns them into HTTP responses.
import type { AppDatabase, Transaction } from "@sfa/db";
import type { CurrentUser } from "../auth/index.ts";
import {
  FileError,
  type FileFormat,
  normaliseHeader,
  type OrderCatalog,
  readTable,
  type Table,
} from "../catalog/index.ts";
import type {
  AdminProjectScope,
  AdminRole,
  OrderSettings,
  OrderSettingsChange,
  ProjectSettings,
} from "../projects/index.ts";
import { type ApiKeyInfo, issueKey, liveKey, revokeKey } from "./api-keys.ts";
import type { ConnectorKey } from "./connector.ts";
import { type ImportSummary, importDirectory, type ProjectContext } from "./import.ts";
import { type OrderDirectory, parseDirectory } from "./rows.ts";

/** Who manages the directories of orders. */
export const DIRECTORY_EDITOR_ROLES: readonly AdminRole[] = ["platform_admin", "project_admin"];

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; reason: "not_found" | "forbidden" }
  /** The file cannot be read at all; the message is safe to show. */
  | { ok: false; reason: "invalid_file"; message: string };

/** A result without a file: the rights to the project decide alone. */
type Access<T> = { ok: true; value: T } | { ok: false; reason: "not_found" | "forbidden" };

export interface DirectoryServiceDeps {
  appDb: AppDatabase;
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  catalog: OrderCatalog;
  /** «Заказы» of the project settings (`projectSettings` of `projects`, task O.9). */
  settings: Pick<ProjectSettings, "orders" | "setOrders">;
}

export class DirectoryService {
  private readonly deps: DirectoryServiceDeps;

  constructor(deps: DirectoryServiceDeps) {
    this.deps = deps;
  }

  get catalog(): OrderCatalog {
    return this.deps.catalog;
  }

  private async project(user: CurrentUser, projectId: string): Promise<Access<ProjectContext>> {
    const scope = await this.deps.adminScope(user, projectId);
    if (!scope) return { ok: false, reason: "not_found" };
    if (!DIRECTORY_EDITOR_ROLES.includes(scope.role)) return { ok: false, reason: "forbidden" };
    return { ok: true, value: { tenantId: scope.tenantId, projectId } };
  }

  /** Reads in a transaction with the project context, after the access check. */
  async read<T>(
    user: CurrentUser,
    projectId: string,
    fn: (tx: Transaction) => Promise<T | undefined>,
  ): Promise<Result<T>> {
    const project = await this.project(user, projectId);
    if (!project.ok) return project;
    const value = await this.deps.appDb.withContext(project.value, fn);
    return value === undefined ? { ok: false, reason: "not_found" } : { ok: true, value };
  }

  async import(
    user: CurrentUser,
    projectId: string,
    directory: OrderDirectory,
    file: { format: FileFormat; content: Buffer },
  ): Promise<Result<ImportSummary>> {
    const project = await this.project(user, projectId);
    if (!project.ok) return project;
    let table: Table;
    let parsed: ReturnType<typeof parseDirectory>;
    try {
      table = await readTable(file.format, file.content);
      parsed = parseDirectory(directory, table);
    } catch (err) {
      if (err instanceof FileError)
        return { ok: false, reason: "invalid_file", message: err.message };
      throw err;
    }
    const header = (column: string) =>
      table.header.find((h) => normaliseHeader(h) === column)?.trim() ?? column;
    const value = await this.deps.appDb.withContext(project.value, (tx) =>
      importDirectory(tx, project.value, this.deps.catalog, directory, parsed, header),
    );
    return { ok: true, value };
  }

  /**
   * «Заказы» of the project settings (task O.9, ADR-0135): read, or changed with `change`; the same
   * rights as the directories. On without a VAT rate — `vat_rate_required`.
   */
  async orderSettings(
    user: CurrentUser,
    projectId: string,
    change?: OrderSettingsChange,
  ): Promise<Access<OrderSettings> | { ok: false; reason: "vat_rate_required" }> {
    const project = await this.project(user, projectId);
    if (!project.ok) return project;
    const value = await this.deps.appDb.withContext(project.value, (tx) =>
      change
        ? this.deps.settings.setOrders(tx, projectId, change)
        : this.deps.settings.orders(tx, projectId),
    );
    if (value === undefined) return { ok: false, reason: "not_found" };
    if (value === "vat_rate_required") return { ok: false, reason: value };
    return { ok: true, value };
  }

  /** The live API key of a project (ADR-0133 п. 3); `null` — none. */
  async apiKey(user: CurrentUser, projectId: string): Promise<Result<ApiKeyInfo | null>> {
    const project = await this.project(user, projectId);
    if (!project.ok) return project;
    const value = await this.deps.appDb.withContext(project.value, liveKey);
    return { ok: true, value: value ?? null };
  }

  /** Issues a new key, revoking the live one; the key is in the result only. */
  async issueApiKey(
    user: CurrentUser,
    projectId: string,
  ): Promise<Result<{ key: string; info: ApiKeyInfo; revoked: string | undefined }>> {
    const project = await this.project(user, projectId);
    if (!project.ok) return project;
    const value = await this.deps.appDb.withContext(project.value, (tx) =>
      issueKey(tx, project.value, user.id),
    );
    return { ok: true, value };
  }

  /** Revokes the live key: its id; none — `not_found`. */
  async revokeApiKey(user: CurrentUser, projectId: string): Promise<Result<string>> {
    const project = await this.project(user, projectId);
    if (!project.ok) return project;
    const id = await this.deps.appDb.withContext(project.value, revokeKey);
    return id === undefined ? { ok: false, reason: "not_found" } : { ok: true, value: id };
  }

  /**
   * A batch of a connector (ADR-0133 п. 4) through the same parsing and import as a file. A table
   * without a required column — `invalid_file` with the message of the file.
   */
  async importBatch(
    key: ConnectorKey,
    directory: OrderDirectory,
    table: Table,
  ): Promise<Result<ImportSummary>> {
    const ctx = { tenantId: key.tenantId, projectId: key.projectId };
    let parsed: ReturnType<typeof parseDirectory>;
    try {
      parsed = parseDirectory(directory, table);
    } catch (err) {
      if (err instanceof FileError) {
        await this.journal(key);
        return { ok: false, reason: "invalid_file", message: err.message };
      }
      throw err;
    }
    const value = await this.deps.appDb.withContext(ctx, (tx) =>
      importDirectory(tx, ctx, this.deps.catalog, directory, parsed, (column) => column),
    );
    return { ok: true, value };
  }

  /**
   * A refused request of a connector touches no data, but is in the access log all the same: an
   * empty transaction under the project of the key writes its row (ADR-0133 п. 5).
   */
  async journal(key: ConnectorKey): Promise<void> {
    await this.deps.appDb.withContext(
      { tenantId: key.tenantId, projectId: key.projectId },
      async () => undefined,
    );
  }
}
