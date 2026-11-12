// Demo orders on staging (task O.17, ADR-0142): the directories of orders over the outlets and SKU
// of the demo project, in the files of the import (ADR-0130), and a command that loads them through
// the admin API as the Project admin would, turns orders on with their settings and gives the
// field workers named «Может создавать заказы».
//
// The files are built from the outlets and SKU themselves (`demoOrderFiles` in demo-order-files.ts):
// the generator writes them to demo/orders/, the command builds them from what the project holds,
// so the image of the API needs no copy of demo/. A rerun imports the
// same rows: every import answers «unchanged», the settings and flags stay.
import type { App } from "./app.ts";
import { SURFACES } from "./app.ts";
import {
  csvText,
  DEMO_ORDER_FILES,
  DEMO_ORDER_SETTINGS,
  type DemoOrderFile,
  type DemoOutlet,
  type DemoProduct,
  demoOrderFiles,
} from "./demo-order-files.ts";

const ADMIN = SURFACES.admin.prefix;

export interface DemoOrderDeps {
  app: App;
  /** An access token of the admin by email. */
  token(email: string): Promise<string>;
  log(line: string): void;
}

export interface DemoOrderOptions {
  projectId: string;
  /** The Project admin the files are imported as. */
  adminEmail: string;
  /** Field workers who get «Может создавать заказы»; the others stay without it (O-1). */
  workers: readonly string[];
}

export interface DemoOrderImport {
  file: DemoOrderFile;
  created: number;
  updated: number;
  unchanged: number;
  deactivated: number;
}

export interface DemoOrderSummary {
  outlets: number;
  products: number;
  imports: DemoOrderImport[];
  /** Field workers whose flag this run turned on (a rerun — none). */
  granted: string[];
  settings: typeof DEMO_ORDER_SETTINGS;
}

/** No such project, a role without the right, nothing to build on or a row the import refused. */
export class DemoOrderError extends Error {}

interface ImportResult {
  created: number;
  updated: number;
  unchanged?: number;
  deactivated?: number;
  errors: { row: number; column: string | null; code: string; message: string }[];
}

interface Person {
  id: string;
  email: string;
  role: string;
  can_order: boolean;
  deactivated_at: string | null;
}

export async function seedDemoOrders(
  deps: DemoOrderDeps,
  options: DemoOrderOptions,
): Promise<DemoOrderSummary> {
  const { app } = deps;
  const base = `/projects/${options.projectId}`;
  const token = await deps.token(options.adminEmail);

  async function call<T>(method: "GET" | "POST" | "PATCH", path: string, payload?: object) {
    const res = await app.inject({
      method,
      url: `${ADMIN}${base}${path}`,
      headers: { authorization: `Bearer ${token}` },
      ...(payload === undefined ? {} : { payload }),
    });
    return { status: res.statusCode, body: res.json() as T };
  }
  async function ok<T>(method: "GET" | "POST" | "PATCH", path: string, payload?: object) {
    const res = await call<T>(method, path, payload);
    if (res.status >= 300) {
      throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(res.body)}`);
    }
    return res.body;
  }
  async function all<T>(path: "outlets" | "products"): Promise<T[]> {
    const rows: T[] = [];
    for (;;) {
      const page = await ok<{ total: number } & Record<typeof path, T[]>>(
        "GET",
        `/${path}?limit=200&offset=${rows.length}`,
      );
      rows.push(...page[path]);
      if (page[path].length === 0 || rows.length >= page.total) return rows;
    }
  }

  const settings = await call("GET", "/order-settings");
  if (settings.status === 403 || settings.status === 404) {
    throw new DemoOrderError(
      `${options.adminEmail} may not change the orders of this project: a Project admin is needed`,
    );
  }
  if (settings.status !== 200) {
    throw new Error(`GET order-settings: ${settings.status} ${JSON.stringify(settings.body)}`);
  }

  // Field workers first: a wrong email stops before anything is written.
  const people = await ok<Person[]>("GET", "/users?status=active");
  const workers = options.workers.map((email) => {
    const found = people.find((p) => p.email.toLowerCase() === email.toLowerCase());
    if (found?.role !== "field_worker" || found.deactivated_at !== null) {
      throw new DemoOrderError(`${email} is not an active field worker of this project`);
    }
    return found;
  });

  const outlets = await all<DemoOutlet>("outlets");
  const products = (
    await all<DemoProduct & { attributes: Record<string, string> }>("products")
  ).map((p) => ({
    ...p,
    volume: p.attributes.volume ?? null,
    rrp: p.attributes.rrp ?? null,
  }));
  if (outlets.length === 0 || products.length === 0) {
    throw new DemoOrderError(
      "the project has no outlets or no SKU: load demo/outlets.csv and demo/products.csv first",
    );
  }

  const files = demoOrderFiles(outlets, products);
  const imports: DemoOrderImport[] = [];
  for (const [file, route] of DEMO_ORDER_FILES) {
    const path = route === "products" ? "/products/import" : `/order-directories/${route}/import`;
    const result = await ok<ImportResult>("POST", path, {
      format: "csv",
      content_base64: Buffer.from(csvText(files[file])).toString("base64"),
    });
    if (result.errors.length > 0) {
      const first = result.errors
        .slice(0, 3)
        .map((e) => `row ${e.row} ${e.column ?? ""} ${e.code}`)
        .join("; ");
      throw new DemoOrderError(`${file}: ${result.errors.length} rows refused (${first})`);
    }
    const line: DemoOrderImport = {
      file,
      created: result.created,
      updated: result.updated,
      unchanged: result.unchanged ?? 0,
      deactivated: result.deactivated ?? 0,
    };
    imports.push(line);
    deps.log(
      `${file}: created ${line.created}, updated ${line.updated}, unchanged ${line.unchanged}, deactivated ${line.deactivated}`,
    );
  }

  // Orders go on after the directories: the phones get both with the same pull (ADR-0135 п. 5).
  await ok("PATCH", "/order-settings", DEMO_ORDER_SETTINGS);
  const granted: string[] = [];
  for (const w of workers) {
    if (w.can_order) continue;
    await ok("PATCH", `/users/${w.id}`, { can_order: true });
    granted.push(w.email);
  }
  return {
    outlets: outlets.length,
    products: products.length,
    imports,
    granted,
    settings: DEMO_ORDER_SETTINGS,
  };
}
