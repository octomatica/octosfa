// Outlets and assignments of a project (task 1.5, RFC-0 «Справочники проекта», ADR-0003,
// ADR-0015 В2). Results are plain values; routes.ts turns them into HTTP responses.

import { messages } from "../../i18n/index.ts";
import type { CurrentUser } from "../auth/index.ts";
import { hasIanaShape, type ProjectLookup, type ProjectMember } from "../projects/index.ts";
import type { CatalogAccess } from "./access.ts";
import { mergeOutlet, type OutletValues, sameOutlet } from "./merge.ts";
import { filledAttributes, type OutletFields, outletEdit } from "./outlet-form.ts";
import { outletRows, type RowError } from "./outlet-rows.ts";
import type {
  CatalogRepository,
  OutletFilter,
  OutletListRow,
  ProjectContext,
  StoredOutlet,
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
  | { ok: false; reason: "list_key_taken" }
  /** The project already has an outlet with this code (task 3.5). */
  | { ok: false; reason: "outlet_code_taken" }
  /** A field of the outlet form is refused; `message` starts with its path (`body/…`). */
  | { ok: false; reason: "invalid_outlet"; message: string };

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
const formerMember = () => messages().catalog.formerFieldWorker;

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
          assignees: assigneeIds.map((id) => ({ id, name: names.get(id) ?? formerMember() })),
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
    return this.withAssignees(project.value.ctx, outletId);
  }

  /** The outlet with the names of its field workers, as the list shows it. */
  private async withAssignees(
    ctx: ProjectContext,
    outletId: string,
  ): Promise<Result<OutletPage["outlets"][number]>> {
    const row = await this.deps.repository.outlet(ctx, outletId);
    if (!row) return { ok: false, reason: "outlet_not_found" };
    const workers = await this.deps.projects.fieldWorkers(ctx, ctx.projectId);
    const names = new Map(workers.map((w) => [w.id, w.name]));
    const { assigneeIds, ...rest } = row;
    return {
      ok: true,
      value: {
        ...rest,
        assignees: assigneeIds.map((id) => ({ id, name: names.get(id) ?? formerMember() })),
      },
    };
  }

  /** A new outlet of the admin form (task 3.5): the rules of an import row with a new code. */
  createOutlet(user: CurrentUser, projectId: string, fields: OutletFields) {
    return this.saveOutlet(user, projectId, undefined, fields);
  }

  /**
   * Changes an outlet from the admin form (task 3.5), deactivation and return included: a field
   * left out keeps its value. An outlet without changes is not written, so its `change_seq` stays.
   */
  updateOutlet(user: CurrentUser, projectId: string, outletId: string, fields: OutletFields) {
    return this.saveOutlet(user, projectId, outletId, fields);
  }

  private async saveOutlet(
    user: CurrentUser,
    projectId: string,
    outletId: string | undefined,
    fields: OutletFields,
  ): Promise<Result<OutletPage["outlets"][number]>> {
    const project = await this.project(user, projectId);
    if (!project.ok) return project;
    const { ctx, timezone: projectTimezone } = project.value;

    const saved = await this.deps.repository.transaction(
      ctx,
      async (tx): Promise<Result<string>> => {
        // ADR-0019 п. 1: first, before reading anything; also makes «is the code taken» exact.
        await tx.lockProject();
        let stored: StoredOutlet | undefined;
        if (outletId !== undefined) {
          stored = await tx.outletById(outletId);
          if (!stored) return { ok: false, reason: "outlet_not_found" };
        }
        const edit = outletEdit(stored, fields);
        if (!edit.ok) return { ok: false, reason: "invalid_outlet", message: edit.message };
        const { externalCode, input } = edit;
        const codeChanged = externalCode !== stored?.externalCode;
        if (codeChanged && (await tx.outletsByCode([externalCode])).size > 0) {
          return { ok: false, reason: "outlet_code_taken" };
        }

        const coordinates =
          input.coordinates !== undefined
            ? input.coordinates
            : stored?.latitude != null && stored.longitude != null
              ? { latitude: stored.latitude, longitude: stored.longitude }
              : null;
        const atCoordinates = coordinates
          ? timezoneAt(coordinates.latitude, coordinates.longitude)
          : undefined;
        const known = await tx.knownTimezones(
          [input.timezone, atCoordinates].filter((z): z is string => !!z),
        );
        if (input.timezone && !known.has(input.timezone)) {
          return {
            ok: false,
            reason: "invalid_outlet",
            message: `body/timezone ${messages().common.notIanaZone}`,
          };
        }
        const values = mergeOutlet(stored, input, (chosen) => {
          if (chosen) return chosen;
          return atCoordinates && known.has(atCoordinates) ? atCoordinates : projectTimezone;
        });

        let id: string;
        if (!stored) id = await tx.insertOutlet(externalCode, values);
        else if (codeChanged || !sameOutlet(stored, values)) {
          id = stored.id;
          await tx.updateOutlet(id, values, codeChanged ? externalCode : undefined);
        } else return { ok: true, value: stored.id };
        await tx.upsertAttributes(filledAttributes(input));
        // ADR-0030 п. 6: fields, attributes and activity change which matrix rules match.
        await tx.recomputeAssortment();
        await tx.outletsChanged([id]);
        return { ok: true, value: id };
      },
    );
    if (!saved.ok) return saved;
    return this.withAssignees(ctx, saved.value);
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
            message: messages().common.notIanaZone,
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
      if (created.length > 0 || updated > 0) {
        await tx.recomputeAssortment();
        await tx.outletsChanged();
      }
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
