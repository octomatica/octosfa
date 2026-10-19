// Outlets and assignments of a project (task 1.5, RFC-0 «Справочники проекта», ADR-0003,
// ADR-0015 В2). Results are plain values; routes.ts turns them into HTTP responses.
import type { CurrentUser } from "../auth/index.ts";
import { hasIanaShape, type ProjectLookup, type ProjectMember } from "../projects/index.ts";
import type { CatalogAccess } from "./access.ts";
import { mergeOutlet, type OutletValues, sameOutlet } from "./merge.ts";
import { outletRows, type RowError } from "./outlet-rows.ts";
import type {
  CatalogRepository,
  OutletFilter,
  OutletListRow,
  ProjectContext,
} from "./repository.ts";
import { FileError, type FileFormat, readTable } from "./table.ts";
import { timezoneAt } from "./timezone.ts";

export type Result<T> =
  | { ok: true; value: T }
  /** The project does not exist or is not visible to the user. */
  | { ok: false; reason: "not_found" }
  /** The user sees the project but may not configure it. */
  | { ok: false; reason: "forbidden" }
  /** The file cannot be read at all; `message` says why. */
  | { ok: false; reason: "invalid_file"; message: string }
  /** The user is not a field worker of the project. */
  | { ok: false; reason: "not_field_worker" }
  /** One of the outlets is not in the project. */
  | { ok: false; reason: "unknown_outlet" }
  /** One of the outlets is deactivated: it cannot be assigned. */
  | { ok: false; reason: "inactive_outlet" }
  /** The outlet or the SKU list of the path is not in the project. */
  | { ok: false; reason: "outlet_not_found" }
  | { ok: false; reason: "list_not_found" }
  /** The project already has a SKU list with this key. */
  | { ok: false; reason: "list_key_taken" };

export interface ImportSummary {
  created: number;
  updated: number;
  unchanged: number;
  /** Rows that were skipped, by row number. */
  errors: RowError[];
}

export interface OutletPage {
  total: number;
  outlets: (Omit<OutletListRow, "assigneeIds"> & { assignees: ProjectMember[] })[];
}

export interface CatalogServiceDeps {
  repository: CatalogRepository;
  projects: ProjectLookup;
  access: CatalogAccess;
}

const notFound = { ok: false, reason: "not_found" } as const;
const forbidden = { ok: false, reason: "forbidden" } as const;

/** Name shown for an assignee who is no longer a field worker of the project. */
export const FORMER_MEMBER = "Former field worker";

/**
 * The project context to configure the project in, with the project's time zone: Platform admin
 * and the Project admin of the project (`access`), the tenant looked up for Platform admin.
 */
export async function configuredProject(
  deps: Pick<CatalogServiceDeps, "access" | "projects">,
  user: CurrentUser,
  projectId: string,
): Promise<Result<{ ctx: ProjectContext; timezone: string }>> {
  const decision = deps.access.configure(user, projectId);
  if (decision === "forbidden") return forbidden;
  const tenantId =
    decision === "platform" ? await deps.projects.tenantOf(projectId) : decision?.tenantId;
  if (!tenantId) return notFound;
  const project = await deps.projects.get({ tenantId, userId: user.id }, projectId);
  if (!project) return notFound;
  return {
    ok: true,
    value: { ctx: { tenantId, projectId, userId: user.id }, timezone: project.timezone },
  };
}

export class CatalogService {
  private readonly deps: CatalogServiceDeps;

  constructor(deps: CatalogServiceDeps) {
    this.deps = deps;
  }

  /** The project context to configure the project in, with the project's time zone. */
  private project(user: CurrentUser, projectId: string) {
    return configuredProject(this.deps, user, projectId);
  }

  async fieldWorkers(user: CurrentUser, projectId: string): Promise<Result<ProjectMember[]>> {
    const project = await this.project(user, projectId);
    if (!project.ok) return project;
    const { ctx } = project.value;
    return { ok: true, value: await this.deps.projects.fieldWorkers(ctx, projectId) };
  }

  async listOutlets(
    user: CurrentUser,
    projectId: string,
    filter: OutletFilter,
  ): Promise<Result<OutletPage>> {
    const project = await this.project(user, projectId);
    if (!project.ok) return project;
    const { ctx } = project.value;
    const [page, workers] = await Promise.all([
      this.deps.repository.list(ctx, filter),
      this.deps.projects.fieldWorkers(ctx, projectId),
    ]);
    const names = new Map(workers.map((w) => [w.id, w.name]));
    return {
      ok: true,
      value: {
        total: page.total,
        outlets: page.rows.map(({ assigneeIds, ...row }) => ({
          ...row,
          assignees: assigneeIds.map((id) => ({ id, name: names.get(id) ?? FORMER_MEMBER })),
        })),
      },
    };
  }

  async outlet(
    user: CurrentUser,
    projectId: string,
    outletId: string,
  ): Promise<Result<OutletPage["outlets"][number]>> {
    const project = await this.project(user, projectId);
    if (!project.ok) return project;
    const { ctx } = project.value;
    const row = await this.deps.repository.outlet(ctx, outletId);
    if (!row) return { ok: false, reason: "outlet_not_found" };
    const workers = await this.deps.projects.fieldWorkers(ctx, projectId);
    const names = new Map(workers.map((w) => [w.id, w.name]));
    const { assigneeIds, ...rest } = row;
    return {
      ok: true,
      value: {
        ...rest,
        assignees: assigneeIds.map((id) => ({ id, name: names.get(id) ?? FORMER_MEMBER })),
      },
    };
  }

  async importOutlets(
    user: CurrentUser,
    projectId: string,
    file: { format: FileFormat; content: Buffer },
  ): Promise<Result<ImportSummary>> {
    const project = await this.project(user, projectId);
    if (!project.ok) return project;
    const { ctx, timezone: projectTimezone } = project.value;

    let parsed: ReturnType<typeof outletRows>;
    try {
      parsed = outletRows(await readTable(file.format, file.content));
    } catch (err) {
      if (err instanceof FileError) {
        return { ok: false, reason: "invalid_file", message: err.message };
      }
      throw err;
    }
    const errors = [...parsed.errors];

    const summary = await this.deps.repository.transaction(ctx, async (tx) => {
      await tx.lockProject();
      // Candidate time zones: written in the file, and computed from coordinates (ADR-0003). The
      // database computes local dates, so a zone it does not know cannot be stored.
      const atCoordinates = new Map<string, string>();
      const zoneOf = (c: { latitude: number; longitude: number }) => {
        const key = `${c.latitude},${c.longitude}`;
        let zone = atCoordinates.get(key);
        if (zone === undefined) {
          zone = timezoneAt(c.latitude, c.longitude);
          atCoordinates.set(key, zone);
        }
        return zone;
      };
      const stored = await tx.outletsByCode(parsed.outlets.map((o) => o.externalCode));
      const candidates = new Set<string>();
      for (const o of parsed.outlets) {
        if (o.timezone) candidates.add(o.timezone);
        const s = stored.get(o.externalCode);
        const coordinates =
          o.coordinates !== undefined
            ? o.coordinates
            : s?.latitude != null && s.longitude != null
              ? { latitude: s.latitude, longitude: s.longitude }
              : null;
        if (coordinates) candidates.add(zoneOf(coordinates));
      }
      const known = await tx.knownTimezones([...candidates]);

      const created: { externalCode: string; values: OutletValues }[] = [];
      let updated = 0;
      let unchanged = 0;
      for (const input of parsed.outlets) {
        // The same check as for a project: the IANA shape, then the exact name in tzdata.
        if (input.timezone && (!hasIanaShape(input.timezone) || !known.has(input.timezone))) {
          errors.push({
            row: input.row,
            column: "timezone",
            code: "invalid_timezone",
            message: "Not an IANA time zone, e.g. Europe/Warsaw",
          });
          continue;
        }
        const before = stored.get(input.externalCode);
        const values = mergeOutlet(before, input, (fromFile, coordinates) => {
          if (fromFile) return fromFile;
          const zone = coordinates ? zoneOf(coordinates) : undefined;
          return zone && known.has(zone) ? zone : projectTimezone;
        });
        if (!before) created.push({ externalCode: input.externalCode, values });
        else if (sameOutlet(before, values)) unchanged++;
        else {
          await tx.updateOutlet(before.id, values);
          updated++;
        }
      }
      await tx.insertOutlets(created);
      await tx.upsertAttributes(parsed.attributes);
      if (created.length > 0 || updated > 0) await tx.recomputeAssortment();
      return { created: created.length, updated, unchanged };
    });

    errors.sort((a, b) => a.row - b.row);
    return { ok: true, value: { ...summary, errors } };
  }

  async assign(
    user: CurrentUser,
    projectId: string,
    userId: string,
    outletIds: readonly string[],
  ): Promise<Result<number>> {
    const project = await this.project(user, projectId);
    if (!project.ok) return project;
    const { ctx } = project.value;
    // ADR-0015 В2: only field workers of this project.
    const workers = await this.deps.projects.fieldWorkers(ctx, projectId);
    if (!workers.some((w) => w.id === userId)) return { ok: false, reason: "not_field_worker" };
    const changed = await this.deps.repository.assign(ctx, userId, outletIds);
    if (changed === undefined) return { ok: false, reason: "unknown_outlet" };
    if (changed === "inactive") return { ok: false, reason: "inactive_outlet" };
    return { ok: true, value: changed };
  }

  async unassign(
    user: CurrentUser,
    projectId: string,
    outletIds: readonly string[],
  ): Promise<Result<number>> {
    const project = await this.project(user, projectId);
    if (!project.ok) return project;
    const changed = await this.deps.repository.unassign(project.value.ctx, outletIds);
    return changed === undefined
      ? { ok: false, reason: "unknown_outlet" }
      : { ok: true, value: changed };
  }
}
