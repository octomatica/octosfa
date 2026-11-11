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
import type { AdminProjectScope, AdminRole } from "../projects/index.ts";
import { type ImportSummary, importDirectory, type ProjectContext } from "./import.ts";
import { type OrderDirectory, parseDirectory } from "./rows.ts";

/** Who manages the directories of orders. */
export const DIRECTORY_EDITOR_ROLES: readonly AdminRole[] = ["platform_admin", "project_admin"];

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; reason: "not_found" | "forbidden" }
  /** The file cannot be read at all; the message is safe to show. */
  | { ok: false; reason: "invalid_file"; message: string };

export interface DirectoryServiceDeps {
  appDb: AppDatabase;
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  catalog: OrderCatalog;
}

export class DirectoryService {
  private readonly deps: DirectoryServiceDeps;

  constructor(deps: DirectoryServiceDeps) {
    this.deps = deps;
  }

  get catalog(): OrderCatalog {
    return this.deps.catalog;
  }

  private async project(user: CurrentUser, projectId: string): Promise<Result<ProjectContext>> {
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
}
