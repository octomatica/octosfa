// SKU, SKU lists and the assortment of outlets (task 2.5, RFC-0 «Справочники проекта», RFC-2
// «Ассортиментная матрица», ADR-0023 В4, ADR-0030). Results are plain values; product-routes.ts
// turns them into HTTP responses. Who may do what — the same as for outlets (access.ts).
import type { CurrentUser } from "../auth/index.ts";
import type { ProjectLookup } from "../projects/index.ts";
import type { CatalogAccess } from "./access.ts";
import { matrixRows, staticListRows } from "./list-rows.ts";
import type {
  ListEntry,
  ListKind,
  OutletAssortmentList,
  ProductFilter,
  ProductPageRows,
  ProductRepository,
  StoredList,
} from "./product-repository.ts";
import { mergeProduct, type ProductValues, productRows, sameProduct } from "./product-rows.ts";
import type { RowError } from "./rows.ts";
import { configuredProject, type ImportSummary, type Result } from "./service.ts";
import { FileError, type FileFormat, readTable, type Table } from "./table.ts";

export interface ListImportSummary {
  /** Rows of the file that were read without errors: SKU of the list or matrix rules. */
  accepted: number;
  /** SKU that entered the list (`static`) or pairs «outlet → SKU» that entered the assortment. */
  added: number;
  /** SKU that left the list or pairs that left the assortment. */
  removed: number;
  /** Skipped rows, by row number. */
  errors: RowError[];
}

export interface ProductServiceDeps {
  repository: ProductRepository;
  projects: ProjectLookup;
  access: CatalogAccess;
}

type File = { format: FileFormat; content: Buffer };

async function table(file: File): Promise<Result<Table>> {
  try {
    return { ok: true, value: await readTable(file.format, file.content) };
  } catch (err) {
    if (err instanceof FileError)
      return { ok: false, reason: "invalid_file", message: err.message };
    throw err;
  }
}

/** Header errors of a file are `FileError` too: the whole file cannot be read. */
function parse<T>(read: () => T): Result<T> {
  try {
    return { ok: true, value: read() };
  } catch (err) {
    if (err instanceof FileError)
      return { ok: false, reason: "invalid_file", message: err.message };
    throw err;
  }
}

const byRow = (a: RowError, b: RowError) => a.row - b.row;

export class ProductService {
  private readonly deps: ProductServiceDeps;

  constructor(deps: ProductServiceDeps) {
    this.deps = deps;
  }

  async products(
    user: CurrentUser,
    projectId: string,
    filter: ProductFilter,
  ): Promise<Result<ProductPageRows>> {
    const project = await configuredProject(this.deps, user, projectId);
    if (!project.ok) return project;
    return { ok: true, value: await this.deps.repository.products(project.value.ctx, filter) };
  }

  /**
   * SKU file (ADR-0030 п. 1): upsert by `external_code`, extra columns become attributes; the
   * assortment of every `matrix` list follows the activity of the SKU (п. 6).
   */
  async importProducts(
    user: CurrentUser,
    projectId: string,
    file: File,
  ): Promise<Result<ImportSummary>> {
    const project = await configuredProject(this.deps, user, projectId);
    if (!project.ok) return project;
    const read = await table(file);
    if (!read.ok) return read;
    const parsed = parse(() => productRows(read.value));
    if (!parsed.ok) return parsed;
    const { products, attributes, errors } = parsed.value;

    const summary = await this.deps.repository.transaction(project.value.ctx, async (tx) => {
      await tx.lockProject();
      const stored = await tx.productsByCode(products.map((p) => p.externalCode));
      const created: { externalCode: string; values: ProductValues }[] = [];
      let updated = 0;
      let unchanged = 0;
      for (const input of products) {
        const before = stored.get(input.externalCode);
        const values = mergeProduct(before, input);
        if (!before) created.push({ externalCode: input.externalCode, values });
        else if (sameProduct(before, values)) unchanged++;
        else {
          await tx.updateProduct(before.id, values);
          updated++;
        }
      }
      await tx.insertProducts(created);
      await tx.upsertAttributes(attributes);
      if (created.length > 0 || updated > 0) {
        await tx.recomputeAssortment();
        await tx.productsChanged();
      }
      return { created: created.length, updated, unchanged };
    });
    return { ok: true, value: { ...summary, errors: [...errors].sort(byRow) } };
  }

  async lists(user: CurrentUser, projectId: string): Promise<Result<StoredList[]>> {
    const project = await configuredProject(this.deps, user, projectId);
    if (!project.ok) return project;
    return { ok: true, value: await this.deps.repository.lists(project.value.ctx) };
  }

  /** A new empty list (ADR-0030 п. 2): its kind never changes. */
  async createList(
    user: CurrentUser,
    projectId: string,
    values: { key: string; name: string; kind: ListKind },
  ): Promise<Result<StoredList>> {
    const project = await configuredProject(this.deps, user, projectId);
    if (!project.ok) return project;
    const created = await this.deps.repository.createList(project.value.ctx, values);
    return created === "taken"
      ? { ok: false, reason: "list_key_taken" }
      : { ok: true, value: created };
  }

  async entries(
    user: CurrentUser,
    projectId: string,
    listId: string,
    page: { offset: number; limit: number },
  ): Promise<Result<{ list: StoredList; total: number; entries: ListEntry[] }>> {
    const project = await configuredProject(this.deps, user, projectId);
    if (!project.ok) return project;
    const { ctx } = project.value;
    const list = await this.deps.repository.list(ctx, listId);
    if (!list) return { ok: false, reason: "list_not_found" };
    const found = await this.deps.repository.entries(ctx, list, page);
    return { ok: true, value: { list, ...found } };
  }

  /**
   * File of a list by its kind (ADR-0030 п. 3–4): the SKU of a `static` list or the rules of a
   * `matrix` one; a new file replaces the previous one. The assortment of a matrix is recomputed
   * in the same transaction.
   */
  async importList(
    user: CurrentUser,
    projectId: string,
    listId: string,
    file: File,
  ): Promise<Result<ListImportSummary>> {
    const project = await configuredProject(this.deps, user, projectId);
    if (!project.ok) return project;
    // Like the other routes: an unknown list is 404 before the file is looked at.
    if (!(await this.deps.repository.list(project.value.ctx, listId))) {
      return { ok: false, reason: "list_not_found" };
    }
    const read = await table(file);
    if (!read.ok) return read;

    return this.deps.repository.transaction(
      project.value.ctx,
      async (tx): Promise<Result<ListImportSummary>> => {
        await tx.lockProject();
        const list = await tx.list(listId);
        if (!list) return { ok: false, reason: "list_not_found" };
        const products = await tx.productCodes();
        if (list.kind === "static") {
          const parsed = parse(() => staticListRows(read.value, { products }));
          if (!parsed.ok) return parsed;
          const change = await tx.replaceItems(list.id, parsed.value.productIds);
          return {
            ok: true,
            value: { accepted: parsed.value.accepted, ...change, errors: parsed.value.errors },
          };
        }
        const [outlets, attributes] = await Promise.all([
          tx.outletCodes(),
          tx.outletAttributeKeys(),
        ]);
        const parsed = parse(() => matrixRows(read.value, { products, outlets }, attributes));
        if (!parsed.ok) return parsed;
        const change = await tx.replaceRules(list.id, parsed.value.rules);
        return {
          ok: true,
          value: { accepted: parsed.value.accepted, ...change, errors: parsed.value.errors },
        };
      },
    );
  }

  /** Assortment of the outlet in every active list (ADR-0030 п. 5). */
  async assortment(
    user: CurrentUser,
    projectId: string,
    outletId: string,
  ): Promise<Result<OutletAssortmentList[]>> {
    const project = await configuredProject(this.deps, user, projectId);
    if (!project.ok) return project;
    const lists = await this.deps.repository.assortment(project.value.ctx, outletId);
    return lists ? { ok: true, value: lists } : { ok: false, reason: "outlet_not_found" };
  }
}
