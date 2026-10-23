// GDPR operator commands (task 7.5, ADR-0090, В4 of slice 7): `delete-project-data` and
// `anonymize-user`, run by us on a request of the client (the controller, RFC-0) by
// docs/runbooks/gdpr-requests.md. Both print a report and change nothing by default; `--execute`
// asks to type the project name (or the email) before anything irreversible.
// They connect as the schema owner (DATABASE_URL_OWNER): the application roles cannot delete
// visits, photos or config versions, nor change an email (ADR-0090 п. 1).
import { parseArgs } from "node:util";
import {
  ANONYMIZED_DOMAIN,
  anonymizeAccount,
  archiveProject,
  createOwnerPool,
  eraseProject,
  findAccount,
  findProjects,
  type ProjectRow,
  projectInventory,
} from "@sfa/db/erasure";
import type { PhotoStorageConfig } from "../config.ts";
import { createProjectFiles, type PrefixUsage, type ProjectFiles } from "./storage.ts";

export interface GdprIO {
  env: Record<string, string | undefined>;
  /** One line of output for the operator. */
  print(line: string): void;
  /** Asks a question and returns the line the operator typed (empty without a terminal). */
  ask(question: string): Promise<string>;
  /** Clock of the receipt; tests fix it. */
  now?: () => Date;
  /** Storage of a test; otherwise built from the S3_* variables. */
  files?: ProjectFiles;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** S3_* as the API reads them (src/config.ts); undefined if the bucket or a key is missing. */
export function storageFromEnv(
  env: Record<string, string | undefined>,
): PhotoStorageConfig | undefined {
  const bucket = env.S3_BUCKET_PHOTOS;
  const accessKeyId = env.S3_ACCESS_KEY_ID;
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY;
  if (!bucket || !accessKeyId || !secretAccessKey) return undefined;
  return {
    endpoint: env.S3_ENDPOINT || undefined,
    region: env.S3_REGION || "us-east-1",
    bucket,
    forcePathStyle: env.S3_FORCE_PATH_STYLE === "true",
    accessKeyId,
    secretAccessKey,
  };
}

function ownerUrl(io: GdprIO): string | undefined {
  const url = io.env.DATABASE_URL_OWNER;
  if (!url) io.print("error: not set: DATABASE_URL_OWNER");
  return url || undefined;
}

const total = (usage: PrefixUsage[]) => usage.reduce((n, u) => n + u.objects, 0);

function printUsage(io: GdprIO, usage: PrefixUsage[]) {
  for (const u of usage) {
    io.print(`  storage ${u.prefix}: ${u.objects} object(s), ${u.bytes} bytes`);
  }
}

/**
 * `delete-project-data --tenant <client> --project <project> [--execute]`, or `--project <id>`.
 * Deletes every row of the project, its files in the bucket and the project itself; members of
 * this project only are anonymized (ADR-0090 п. 2–4). A project that is gone from the database but
 * still has files (a crash between the steps) is found by id: then only the files go.
 * Exit code: 0 — report printed or everything deleted; 1 — nothing (more) done.
 */
export async function runDeleteProjectData(argv: string[], io: GdprIO): Promise<number> {
  let values: { tenant?: string | undefined; project?: string | undefined; execute?: boolean };
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        tenant: { type: "string" },
        project: { type: "string" },
        execute: { type: "boolean", default: false },
      },
    }));
  } catch (err) {
    io.print(`error: ${(err as Error).message}`);
    return 1;
  }
  const ref = values.project?.trim();
  const byId = ref !== undefined && UUID.test(ref);
  if (!ref || (!byId && !values.tenant?.trim())) {
    io.print(
      "usage: delete-project-data --tenant <client> --project <project> [--execute] | --project <id> [--execute]",
    );
    return 1;
  }
  const url = ownerUrl(io);
  if (!url) return 1;
  const storage = io.files ? undefined : storageFromEnv(io.env);
  if (!io.files && !storage) {
    io.print("error: not set: S3_BUCKET_PHOTOS, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY");
    return 1;
  }
  const files = io.files ?? createProjectFiles(storage as PhotoStorageConfig);
  const pool = createOwnerPool(url);
  try {
    const found = await findProjects(pool, { tenant: values.tenant?.trim() ?? "", project: ref });
    const project: ProjectRow | undefined = found[0];
    if (!project && !byId) {
      io.print("error: no such project of this client, nothing changed");
      return 1;
    }
    const projectId = project?.id ?? ref.toLowerCase();

    // Report (S7-4): rows per table and objects per prefix.
    if (project) {
      io.print(
        `project ${project.name} (${project.id}) of client ${project.tenantName}, status ${project.status}`,
      );
      const inventory = await projectInventory(pool, project.id);
      for (const t of inventory.tables) if (t.rows > 0) io.print(`  ${t.table}: ${t.rows} row(s)`);
      const rows = inventory.tables.reduce((n, t) => n + t.rows, 0);
      io.print(`  rows in total: ${rows} in ${inventory.tables.length} table(s), and the project`);
      io.print(
        `  accounts to anonymize (members of this project only): ${inventory.accountsToAnonymize}`,
      );
    } else {
      io.print(`project ${projectId} is not in the database (already deleted?); files only`);
    }
    const before = await files.usage(projectId);
    printUsage(io, before);
    if (!project && total(before) === 0) {
      io.print("nothing to delete");
      return 0;
    }
    if (!values.execute) {
      io.print("report only, nothing changed; to delete irreversibly run again with --execute");
      return 0;
    }

    const expected = project ? project.name : projectId;
    const typed = await io.ask(
      `This deletes the data irreversibly. Type the ${project ? "project name" : "project id"} to confirm: `,
    );
    if (typed.trim() !== expected) {
      io.print("error: the confirmation does not match, nothing changed");
      return 1;
    }

    const started = (io.now ?? (() => new Date()))();
    if (project) await archiveProject(pool, project.id);
    // Files first: if the database part fails, a re-run by name still finds the project.
    let removed = await files.remove(projectId);
    const result = await eraseProject(pool, projectId);
    // Again: a thumbnail or an export written while the rows were going.
    removed += await files.remove(projectId);

    const leftFiles = total(await files.usage(projectId));
    const leftProject = (await findProjects(pool, { project: projectId })).length;
    const rows = Object.values(result.deleted).reduce((n, v) => n + v, 0);
    io.print(
      `deleted: ${rows} row(s), ${removed} object(s); anonymized ${result.anonymized} account(s)`,
    );
    if (leftFiles > 0 || leftProject > 0) {
      io.print(`error: not finished (${leftFiles} object(s) left); run the command again`);
      return 1;
    }
    io.print(
      `receipt: project ${projectId}${project ? ` "${project.name}" of client "${project.tenantName}"` : ""} deleted at ${started.toISOString()}`,
    );
    return 0;
  } finally {
    await pool.end();
    files.close();
  }
}

/**
 * `anonymize-user <email> [--execute] [--all-clients]` (ADR-0090 п. 5, В4): the person becomes
 * «Former employee N»; visits and photos stay. An account with memberships of several clients needs
 * `--all-clients` (each of them is a controller of its data). Exit code: 0 — report printed,
 * anonymized or already anonymized; 1 — nothing done.
 */
export async function runAnonymizeUser(argv: string[], io: GdprIO): Promise<number> {
  let parsed: { values: { execute?: boolean; "all-clients"?: boolean }; positionals: string[] };
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        execute: { type: "boolean", default: false },
        "all-clients": { type: "boolean", default: false },
      },
    });
  } catch (err) {
    io.print(`error: ${(err as Error).message}`);
    return 1;
  }
  const email = parsed.positionals[0]?.trim();
  if (!email || parsed.positionals.length !== 1) {
    io.print("usage: anonymize-user <email> [--execute] [--all-clients]");
    return 1;
  }
  const url = ownerUrl(io);
  if (!url) return 1;
  const pool = createOwnerPool(url);
  try {
    const account = await findAccount(pool, email);
    if (!account) {
      io.print(
        "error: no account with this email (anonymized already, or a typo), nothing changed",
      );
      return 1;
    }
    if (account.email.endsWith(`@${ANONYMIZED_DOMAIN}`)) {
      io.print(`${account.name} is anonymized already, nothing changed`);
      return 0;
    }
    if (account.isPlatformAdmin) {
      io.print("error: a Platform admin is not a member of a client, nothing changed");
      return 1;
    }
    io.print(`account ${account.id}: ${account.name}`);
    for (const m of account.memberships) {
      io.print(`  member of ${m.project} (client ${m.tenant}) as ${m.role}`);
    }
    io.print(
      `  devices to revoke: ${account.activeDevices}; sessions to revoke: ${account.activeSessions}; visits kept: ${account.visits}`,
    );
    const clients = new Set(account.memberships.map((m) => m.tenant));
    if (!parsed.values.execute) {
      io.print("report only, nothing changed; to anonymize irreversibly run again with --execute");
      return 0;
    }
    if (clients.size > 1 && !parsed.values["all-clients"]) {
      io.print(
        `error: the account is a member of ${clients.size} clients; agree with each of them and add --all-clients, nothing changed`,
      );
      return 1;
    }
    const typed = await io.ask("This is irreversible. Type the email to confirm: ");
    if (typed.trim().toLowerCase() !== account.email.toLowerCase()) {
      io.print("error: the confirmation does not match, nothing changed");
      return 1;
    }
    const result = await anonymizeAccount(pool, account.id);
    if (result.outcome !== "anonymized") {
      io.print(`error: not anonymized (${result.outcome}), nothing changed`);
      return 1;
    }
    const at = (io.now ?? (() => new Date()))().toISOString();
    io.print(`receipt: account ${account.id} anonymized as "${result.name}" at ${at}`);
    return 0;
  } finally {
    await pool.end();
  }
}
