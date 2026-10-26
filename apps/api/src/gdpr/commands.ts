// GDPR operator commands (task 7.5, ADR-0091, В4 of slice 7): `delete-project-data`,
// `delete-client-data` (ADR-0096) and `anonymize-user`, run by us on a request of the client (the controller, RFC-0) by
// docs/runbooks/gdpr-requests.md. All print a report and change nothing by default; `--execute`
// asks to type the project or client name (or the email) before anything irreversible.
// `export-chat-data` (ADR-0100 п. 10, ADR-0107) changes nothing: it writes a person's chat data
// to a folder; `export-location-data` (task L.4, ADR-0124 п. 11) — their location log to a CSV.
// They connect as the schema owner (DATABASE_URL_OWNER): the application roles cannot delete
// visits, photos or config versions, nor change an email (ADR-0091 п. 1).
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  ANONYMIZED_DOMAIN,
  anonymizeAccount,
  archiveProject,
  archiveTenant,
  chatExport,
  createOwnerPool,
  deleteLatePoints,
  eraseProject,
  eraseTenant,
  findAccount,
  findProjects,
  findTenant,
  locationExport,
  type ProjectRow,
  projectInventory,
  tenantAccountsToAnonymize,
} from "@sfa/db/erasure";
import type pg from "pg";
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
 * this project only are anonymized (ADR-0091 п. 2–4). A project that is gone from the database but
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
    const done = await eraseWithFiles(pool, files, projectId);
    const leftFiles = total(await files.usage(projectId));
    const leftProject = (await findProjects(pool, { project: projectId })).length;
    io.print(
      `deleted: ${done.rows} row(s), ${done.removed} object(s); anonymized ${done.anonymized} account(s)`,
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
 * Files, rows, files again (ADR-0091 п. 4): files first, so that if the database part fails a
 * re-run by name still finds the project; again for a thumbnail or an export written meanwhile.
 */
async function eraseWithFiles(pool: pg.Pool, files: ProjectFiles, projectId: string) {
  let removed = await files.remove(projectId);
  const result = await eraseProject(pool, projectId);
  removed += await files.remove(projectId);
  const rows = Object.values(result.deleted).reduce((n, v) => n + v, 0);
  return { rows, removed, anonymized: result.anonymized };
}

/**
 * `delete-client-data --tenant <client> [--execute]`, or `--tenant <id>` (ADR-0096): every project
 * of the client as `delete-project-data` does it, one after another, then the client row. Members
 * of this client only are anonymized. A re-run after a crash continues while the client row is
 * there; it goes last, after the check. Exit code: 0 — report printed or everything deleted; 1 —
 * nothing (more) done.
 */
export async function runDeleteClientData(argv: string[], io: GdprIO): Promise<number> {
  let values: { tenant?: string | undefined; execute?: boolean };
  try {
    ({ values } = parseArgs({
      args: argv,
      options: { tenant: { type: "string" }, execute: { type: "boolean", default: false } },
    }));
  } catch (err) {
    io.print(`error: ${(err as Error).message}`);
    return 1;
  }
  const ref = values.tenant?.trim();
  if (!ref) {
    io.print("usage: delete-client-data --tenant <client name or id> [--execute]");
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
    const tenant = await findTenant(pool, ref);
    if (!tenant) {
      io.print("error: no such client, nothing changed");
      return 1;
    }

    // Report: rows and objects per project, accounts of this client only.
    io.print(
      `client ${tenant.name} (${tenant.id}), status ${tenant.status}, ${tenant.projects.length} project(s)`,
    );
    for (const p of tenant.projects) {
      const inventory = await projectInventory(pool, p.id);
      const rows = inventory.tables.reduce((n, t) => n + t.rows, 0);
      const usage = await files.usage(p.id);
      const bytes = usage.reduce((n, u) => n + u.bytes, 0);
      io.print(
        `  project ${p.name} (${p.id}), status ${p.status}: ${rows} row(s), ${total(usage)} object(s), ${bytes} bytes`,
      );
    }
    io.print(
      `  accounts to anonymize (members of this client only): ${await tenantAccountsToAnonymize(pool, tenant.id)}`,
    );
    if (!values.execute) {
      io.print("report only, nothing changed; to delete irreversibly run again with --execute");
      return 0;
    }

    const typed = await io.ask(
      "This deletes all data of the client irreversibly. Type the client name to confirm: ",
    );
    if (typed.trim() !== tenant.name) {
      io.print("error: the confirmation does not match, nothing changed");
      return 1;
    }

    const started = (io.now ?? (() => new Date()))();
    await archiveTenant(pool, tenant.id);
    let rows = 0;
    let removed = 0;
    let anonymized = 0;
    for (const p of tenant.projects) {
      // The id first: if the run breaks after the rows of this project, its leftover files are
      // found by `delete-project-data --project <id>`.
      io.print(`deleting project ${p.name} (${p.id})`);
      removed += await files.remove(p.id);
      // The rows stay while files are left: the project, and with it its prefixes, can be found by
      // the client on a re-run. Once the client row is gone, nothing points to them.
      const left = total(await files.usage(p.id));
      if (left > 0) {
        io.print(`error: not finished (${left} object(s) left); run the command again`);
        return 1;
      }
      const result = await eraseProject(pool, p.id);
      // Again: a thumbnail or an export written while the rows were going.
      removed += await files.remove(p.id);
      rows += Object.values(result.deleted).reduce((n, v) => n + v, 0);
      anonymized += result.anonymized;
    }
    // A project created after the report (the client was active until the archive above).
    const late = (await findTenant(pool, tenant.id))?.projects ?? [];
    let leftFiles = 0;
    for (const p of tenant.projects) leftFiles += total(await files.usage(p.id));
    const outcome = late.length === 0 && leftFiles === 0 ? await eraseTenant(pool, tenant.id) : "";
    io.print(`deleted: ${rows} row(s), ${removed} object(s); anonymized ${anonymized} account(s)`);
    if (outcome !== "deleted") {
      io.print(
        `error: not finished (${late.length} project(s), ${leftFiles} object(s) left); run the command again`,
      );
      return 1;
    }
    io.print(
      `receipt: client ${tenant.id} "${tenant.name}" with ${tenant.projects.length} project(s) deleted at ${started.toISOString()}`,
    );
    return 0;
  } finally {
    await pool.end();
    files.close();
  }
}

/**
 * `anonymize-user <email> [--execute] [--all-clients]` (ADR-0091 п. 5, В4): the person becomes
 * «Former employee N»; visits and photos stay, points of the location log go (ADR-0124 п. 11). An account with memberships of several clients needs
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
      // Points sent by the phone in the minutes after the anonymization (ADR-0124 п. 11): the
      // repeat by the new address deletes them, the person's deletion is ordered already.
      if (account.locationPoints === 0) {
        io.print(`${account.name} is anonymized already, nothing changed`);
      } else if (!parsed.values.execute) {
        io.print(
          `${account.name} is anonymized already; location points arrived later: ${account.locationPoints}; to delete them run again with --execute`,
        );
      } else {
        const deleted = await deleteLatePoints(pool, account.id);
        io.print(
          `${account.name} is anonymized already; deleted ${deleted} location point(s) that arrived later`,
        );
      }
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
      `  devices to revoke: ${account.activeDevices}; sessions to revoke: ${account.activeSessions}; visits kept: ${account.visits}; chat messages kept: ${account.chatMessages}; location points to delete: ${account.locationPoints}`,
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

/** Extension of a storage key (`.jpg`, `.pdf`); the original name of the file is in the JSON. */
const extension = (key: string) => /\.[a-z0-9]{1,5}$/i.exec(key)?.[0].toLowerCase() ?? "";

/**
 * `export-chat-data --project <id> --user <email> --out <folder>`, or `--tenant <client> --project
 * <project>` (ADR-0100 п. 10, ADR-0107): the chats of the person in the project, the messages they
 * wrote and their attachments go to `<folder>/chat-export-<user id>-<time>/`: `chat-data.json` and
 * `files/`. Messages of other people are not exported. Texts are never printed: the output goes
 * to the log of the request. Exit code: 0 — written, or nothing to write; 1 — nothing done.
 */
export async function runExportChatData(argv: string[], io: GdprIO): Promise<number> {
  let values: {
    tenant?: string | undefined;
    project?: string | undefined;
    user?: string | undefined;
    out?: string | undefined;
  };
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        tenant: { type: "string" },
        project: { type: "string" },
        user: { type: "string" },
        out: { type: "string" },
      },
    }));
  } catch (err) {
    io.print(`error: ${(err as Error).message}`);
    return 1;
  }
  const ref = values.project?.trim();
  const email = values.user?.trim();
  const out = values.out?.trim();
  const byId = ref !== undefined && UUID.test(ref);
  if (!ref || !email || !out || (!byId && !values.tenant?.trim())) {
    io.print(
      "usage: export-chat-data --project <id> --user <email> --out <folder> | --tenant <client> --project <project> --user <email> --out <folder>",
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
    const project = (
      await findProjects(pool, { tenant: values.tenant?.trim() ?? "", project: ref })
    )[0];
    if (!project) {
      io.print("error: no such project, nothing written");
      return 1;
    }
    const account = await findAccount(pool, email);
    if (!account) {
      io.print(
        "error: no account with this email (anonymized already, or a typo), nothing written",
      );
      return 1;
    }
    io.print(`project ${project.name} (${project.id}) of client ${project.tenantName}`);
    io.print(`account ${account.id}: ${account.name}`);
    const data = await chatExport(pool, project.id, account.id);
    if (data.chats.length === 0 && data.messages.length === 0) {
      io.print("no chat data of this person in the project, nothing written");
      return 0;
    }

    const at = (io.now ?? (() => new Date()))();
    const stamp = at
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d+Z$/, "Z");
    const folder = join(out, `chat-export-${account.id}-${stamp}`);
    await mkdir(out, { recursive: true });
    try {
      // Not recursive: an export of the same second is not overwritten.
      await mkdir(folder, { mode: 0o700 });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      io.print(`error: ${folder} exists already, nothing written`);
      return 1;
    }
    let included = 0;
    let gone = 0;
    let bytes = 0;
    try {
      await mkdir(join(folder, "files"), { mode: 0o700 });

      const messages = [];
      for (const m of data.messages) {
        const attachments = [];
        for (const a of m.attachments) {
          let status: "included" | "deleted" | "not_uploaded" | "missing" = "included";
          let file: string | null = null;
          if (a.deletedAt) status = "deleted";
          else if (!a.uploadedAt) status = "not_uploaded";
          else {
            const body = await files.get(a.storageKey);
            if (body === undefined) status = "missing";
            else {
              file = `files/${a.id}${extension(a.storageKey)}`;
              await writeFile(join(folder, file), body, { mode: 0o600 });
              bytes += body.byteLength;
            }
          }
          if (file) included += 1;
          else gone += 1;
          attachments.push({
            kind: a.kind,
            file_name: a.fileName,
            content_type: a.contentType,
            size_bytes: a.sizeBytes,
            uploaded_at: a.uploadedAt?.toISOString() ?? null,
            deleted_at: a.deletedAt?.toISOString() ?? null,
            status,
            file,
          });
        }
        messages.push({
          id: m.id,
          chat_id: m.chatId,
          seq: m.seq,
          sent_at: m.createdAt.toISOString(),
          text: m.text,
          reply_to_seq: m.replyToSeq,
          card: m.entityKind ? { kind: m.entityKind, id: m.entityId } : null,
          deleted_at: m.deletedAt?.toISOString() ?? null,
          attachments,
        });
      }
      const document = {
        exported_at: at.toISOString(),
        client: project.tenantName,
        project: { id: project.id, name: project.name },
        person: { id: account.id, name: account.name, email: account.email },
        chats: data.chats.map((c) => ({
          id: c.id,
          kind: c.kind,
          name: c.name,
          joined_at: c.joinedAt?.toISOString() ?? null,
          left_at: c.leftAt?.toISOString() ?? null,
          read_up_to_seq: c.readSeq,
        })),
        messages,
      };
      await writeFile(join(folder, "chat-data.json"), `${JSON.stringify(document, null, 2)}\n`, {
        mode: 0o600,
      });
    } catch (err) {
      // A half-written export holds personal data: it goes, the operator runs the command again.
      await rm(folder, { recursive: true, force: true });
      io.print(`error: ${(err as Error).message}; the partial export was removed, nothing written`);
      return 1;
    }
    const deleted = data.messages.filter((m) => m.deletedAt).length;
    io.print(
      `  chats: ${data.chats.length}; messages: ${data.messages.length} (deleted ${deleted}); attachments: ${included} included (${bytes} bytes), ${gone} gone`,
    );
    io.print(`written: ${folder}`);
    return 0;
  } finally {
    await pool.end();
    files.close();
  }
}

/** Columns of the CSV of `export-location-data`; every value is a number, a time, an id or a word. */
const LOCATION_COLUMNS = [
  "measured_at",
  "source",
  "lat",
  "lon",
  "accuracy_m",
  "visit_id",
  "received_at",
  "clock_skew_ms",
] as const;

/**
 * `export-location-data --project <id> --user <email> --out <folder>`, or `--tenant <client>
 * --project <project>` (task L.4, ADR-0124 п. 11): the points of the location log of the person in
 * the project — all that retention has kept — go to `<folder>/location-export-<user id>-<time>.csv`
 * by the time of the measurement (UTC, corrected by the clock skew of the phone). Coordinates are
 * never printed: the output goes to the log of the request. Exit code: 0 — written, or nothing to
 * write; 1 — nothing done.
 */
export async function runExportLocationData(argv: string[], io: GdprIO): Promise<number> {
  let values: {
    tenant?: string | undefined;
    project?: string | undefined;
    user?: string | undefined;
    out?: string | undefined;
  };
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        tenant: { type: "string" },
        project: { type: "string" },
        user: { type: "string" },
        out: { type: "string" },
      },
    }));
  } catch (err) {
    io.print(`error: ${(err as Error).message}`);
    return 1;
  }
  const ref = values.project?.trim();
  const email = values.user?.trim();
  const out = values.out?.trim();
  const byId = ref !== undefined && UUID.test(ref);
  if (!ref || !email || !out || (!byId && !values.tenant?.trim())) {
    io.print(
      "usage: export-location-data --project <id> --user <email> --out <folder> | --tenant <client> --project <project> --user <email> --out <folder>",
    );
    return 1;
  }
  const url = ownerUrl(io);
  if (!url) return 1;
  const pool = createOwnerPool(url);
  try {
    const project = (
      await findProjects(pool, { tenant: values.tenant?.trim() ?? "", project: ref })
    )[0];
    if (!project) {
      io.print("error: no such project, nothing written");
      return 1;
    }
    const account = await findAccount(pool, email);
    if (!account) {
      io.print(
        "error: no account with this email (anonymized already, or a typo), nothing written",
      );
      return 1;
    }
    io.print(`project ${project.name} (${project.id}) of client ${project.tenantName}`);
    io.print(`account ${account.id}: ${account.name}`);
    const points = await locationExport(pool, project.id, account.id);
    if (points.length === 0) {
      io.print("no location points of this person in the project, nothing written");
      return 0;
    }

    const at = (io.now ?? (() => new Date()))();
    const stamp = at
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d+Z$/, "Z");
    const file = join(out, `location-export-${account.id}-${stamp}.csv`);
    const lines = [LOCATION_COLUMNS.join(",")];
    for (const p of points) {
      lines.push(
        [
          p.measuredAt.toISOString(),
          p.source,
          p.lat,
          p.lon,
          p.accuracyM,
          p.visitId ?? "",
          p.receivedAt.toISOString(),
          p.clockSkewMs,
        ].join(","),
      );
    }
    await mkdir(out, { recursive: true });
    try {
      // `wx`: an export of the same second is not overwritten.
      await writeFile(file, `${lines.join("\n")}\n`, { mode: 0o600, flag: "wx" });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      io.print(`error: ${file} exists already, nothing written`);
      return 1;
    }
    const first = points[0]?.measuredAt.toISOString();
    const last = points.at(-1)?.measuredAt.toISOString();
    io.print(`  points: ${points.length}, measured from ${first} to ${last}`);
    io.print(`written: ${file}`);
    return 0;
  } finally {
    await pool.end();
  }
}
