// Exports (task 5.9, S5-6, ADR-0076) against Postgres, MinIO and Valkey in containers: the stored
// query runs as sfa_app with the project context through a cursor; the Excel file opens with typed
// cells and the sheet «Parameters»; the ZIP has its photos named `date_outlet_question_N.jpg`; too
// many rows and a too heavy query fail the export at once; the dispatcher queues queued and
// stalled exports and the BullMQ worker runs them.
import { randomUUID } from "node:crypto";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { createAppDatabase, type ExportSheet, type ReportExportJob } from "@sfa/db";
import ExcelJS from "exceljs";
import pino from "pino";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  addVisit,
  createWorld,
  migratedDatabase,
  query,
  type TestDatabase,
  type World,
} from "../../test/db.ts";
import { type Minio, startMinio, startValkey, type Valkey } from "../../test/storage.ts";
import { readZip } from "../../test/zip.ts";
import { rebuildProject } from "../marts/rebuild.ts";
import { createPhotoFiles, type PhotoFiles } from "../thumbs/files.ts";
import { EXPORT_LIMITS, EXPORT_MAX_RUNS, ExportRefused, exportKey, runExport } from "./job.ts";
import { createExportQueue, startExportDispatcher, startExportWorker } from "./queue.ts";

let db: TestDatabase;
let app: ReturnType<typeof createAppDatabase>;
let minio: Minio;
let valkey: Valkey;
let files: PhotoFiles;
let w: World;
let other: World;

beforeAll(async () => {
  [db, minio, valkey] = await Promise.all([migratedDatabase(), startMinio(), startValkey()]);
  app = createAppDatabase({ connectionString: db.appUrl, max: 6 });
  files = createPhotoFiles(minio.config);
  w = await createWorld(db.ownerUrl, "Exports");
  other = await createWorld(db.ownerUrl, "Other");
  for (const world of [w, other]) {
    await addVisit(db.ownerUrl, world, { date: "2026-10-20" });
    await rebuildProject(app, world.ctx);
  }
});

afterAll(async () => {
  files?.close();
  await app?.close();
  await Promise.all([minio?.stop(), valkey?.stop()]);
});

/** Visits per user and day of the project — as the compiler would write it, parameters apart. */
const VISITS_QUERY = {
  text: `SELECT fv.user_id::text AS c0, du.name AS l0, to_char(fv.visit_date, 'YYYY-MM-DD') AS c1,
                count(*)::int AS c2, 12.5::numeric AS c3, 33.3::numeric AS c4,
                to_char(max(fv.started_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS c5
           FROM rpt.fact_visit fv
           JOIN rpt.dim_user du ON du.project_id = fv.project_id AND du.user_id = fv.user_id
          WHERE fv.visit_date >= $1::date
          GROUP BY fv.user_id, du.name, fv.visit_date
          ORDER BY du.name LIMIT $2`,
  params: ["2026-10-01", 1001],
};

/** An Excel job of one sheet «Data» (fields of the sheet and the row limit can be replaced). */
const excelJob = (
  overrides: Partial<ExportSheet> & { maxRows?: number; more?: ExportSheet[] } = {},
): ReportExportJob => {
  const { maxRows, more, ...sheet } = overrides;
  return {
    kind: "excel",
    sheets: [
      {
        name: "Data",
        query: VISITS_QUERY,
        columns: [
          { field: "sys.user", label: "Staff", type: "user" },
          { field: "sys.date", label: "Date", type: "date", grain: "day" },
          { field: "sys.visits", label: "Visits", type: "integer" },
          { field: "q.price", label: "Price", type: "money", currency: "PLN" },
          { field: "sys.plan_completion", label: "Plan completion, %", type: "percent" },
          { field: "sys.last_visit_at", label: "Last visit", type: "datetime" },
        ],
        labelled: [0],
        ...sheet,
      },
      ...(more ?? []),
    ],
    maxRows: maxRows ?? 1000,
    timezone: "Europe/Warsaw",
    parameters: [
      ["Report", "Team activity"],
      ["Period", "2026-10-01 – 2026-10-31"],
      ["Exported by", "Admin Exports"],
    ],
  };
};

/** A second sheet: numbers 1…n of a series. */
const seriesSheet = (name: string, n: number): ExportSheet => ({
  name,
  query: { text: "SELECT g AS c0 FROM generate_series(1, $1::int) g", params: [n] },
  columns: [{ field: "n", label: "N", type: "integer" }],
  labelled: [],
});

async function insertExport(
  world: World,
  job: ReportExportJob,
  extra: {
    status?: string;
    updatedAt?: string;
    createdBy?: string;
    locale?: string;
    /** `orders` — the order list of the admin (task O.10): an Excel job without a report. */
    kind?: "orders";
  } = {},
) {
  const id = randomUUID();
  const kind = extra.kind ?? job.kind;
  await query(
    db.ownerUrl,
    `INSERT INTO report_export (id, tenant_id, project_id, created_by, kind, report_id, title, job,
                                status, created_at, updated_at, expires_at, locale)
     VALUES ($1, $2, $3, $4, $5, $6, 'Export', $7, $8, now(), coalesce($9::timestamptz, now()),
             now() + interval '7 days', coalesce($10, 'en'))`,
    [
      id,
      world.tenant,
      world.project,
      extra.createdBy ?? world.admin,
      kind,
      kind === "excel" ? await reportOf(world) : null,
      JSON.stringify(job),
      extra.status ?? "queued",
      extra.updatedAt ?? null,
      extra.locale ?? null,
    ],
  );
  return id;
}

/** A report of the project for the foreign key of an Excel export. */
async function reportOf(world: World): Promise<string> {
  const [row] = await query(
    db.ownerUrl,
    `INSERT INTO report (tenant_id, project_id, template_key, views)
     VALUES ($1, $2, 'team_activity', '[{"schema_version": 1, "title": "T", "view": "kpi", "metrics": [{"field": "sys.visits"}]}]')
     ON CONFLICT (project_id, template_key) DO UPDATE SET updated_at = now()
     RETURNING id`,
    [world.tenant, world.project],
  );
  return row?.id as string;
}

const rowOf = async (id: string) =>
  (
    await query(
      db.ownerUrl,
      `SELECT status, done_count, storage_key, size_bytes, error, attempts, finished_at IS NOT NULL AS finished
         FROM report_export WHERE id = $1`,
      [id],
    )
  )[0];

const object = async (key: string) => {
  const res = await minio.client.send(
    new GetObjectCommand({ Bucket: minio.config.bucket, Key: key }),
  );
  return Buffer.from(
    await (res.Body as { transformToByteArray(): Promise<Uint8Array> }).transformToByteArray(),
  );
};

const ids = (world: World, exportId: string) => ({ ...world.ctx, exportId });

describe("an Excel export", () => {
  test("runs the stored query of its project and writes a typed workbook under exports/", async () => {
    const id = await insertExport(w, excelJob({ more: [seriesSheet("Series", 2)] }));
    const result = await runExport({ db: app, files }, ids(w, id));
    const [created] = await query(
      db.ownerUrl,
      "SELECT created_at FROM report_export WHERE id = $1",
      [id],
    );
    const key = exportKey(w.project, id, new Date(created?.created_at), "xlsx");
    expect(key).toMatch(new RegExp(`^exports/${w.project}/\\d{4}/\\d{2}/${id}\\.xlsx$`));
    // Rows of all sheets together.
    expect(result).toMatchObject({ outcome: "done", key, count: 3 });
    const row = await rowOf(id);
    expect(row).toMatchObject({ status: "done", done_count: 3, storage_key: key, finished: true });
    expect(Number(row?.size_bytes)).toBeGreaterThan(0);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await object(key)) as unknown as ExcelJS.Buffer);
    expect(workbook.worksheets.map((s) => s.name)).toEqual(["Data", "Series", "Parameters"]);
    const series = workbook.getWorksheet("Series") as ExcelJS.Worksheet;
    expect(series.getSheetValues().slice(1)).toEqual([
      [undefined, "N"],
      [undefined, 1],
      [undefined, 2],
    ]);
    const data = workbook.getWorksheet("Data") as ExcelJS.Worksheet;
    // Only the visit of this project: RLS and the context of the export's project.
    expect(data.rowCount).toBe(2);
    const cells = data.getRow(2);
    expect(cells.getCell(1).value).toBe("Worker Exports");
    expect(cells.getCell(2).type).toBe(ExcelJS.ValueType.Date);
    expect(cells.getCell(2).value).toEqual(new Date("2026-10-20T00:00:00Z"));
    expect(cells.getCell(3).type).toBe(ExcelJS.ValueType.Number);
    expect(cells.getCell(3).value).toBe(1);
    expect(cells.getCell(4).value).toBe(12.5);
    expect(cells.getCell(4).numFmt).toBe('#,##0.00 "PLN"');
    expect(cells.getCell(5).type).toBe(ExcelJS.ValueType.Number);
    expect(cells.getCell(5).value).toBe(0.333);
    expect(cells.getCell(5).numFmt).toBe("0.0%");
    // The start 09:00 UTC is 11:00 on the wall clock of the project (Warsaw, summer time).
    expect(cells.getCell(6).value).toEqual(new Date("2026-10-20T11:00:00Z"));
    const params = workbook.getWorksheet("Parameters") as ExcelJS.Worksheet;
    expect(params.getSheetValues().slice(1)).toEqual([
      [undefined, "Report", "Team activity"],
      [undefined, "Period", "2026-10-01 – 2026-10-31"],
      [undefined, "Exported by", "Admin Exports"],
      [undefined, "Rows", "3"],
    ]);
  });

  test("an export of the order list (task O.10, ADR-0136): an Excel file without a report", async () => {
    const statuses = {
      name: "Orders",
      query: {
        text: "SELECT 7 AS c0, 'failed'::text AS c1, 330.5::numeric AS c2",
        params: [],
      },
      columns: [
        { field: "order.number", label: "Number", type: "integer" },
        {
          field: "order.transfer_status",
          label: "Transfer",
          type: "text",
          options: { failed: "Failed" },
        },
        { field: "order.total_sum", label: "Sum", type: "money" },
      ],
      labelled: [],
    } satisfies ExportSheet;
    const job = excelJob({ ...statuses, more: [seriesSheet("Lines", 1)] });
    const id = await insertExport(w, job, { kind: "orders" });
    const result = await runExport({ db: app, files }, ids(w, id));
    expect(result).toMatchObject({ outcome: "done", count: 2 });
    const key = (await rowOf(id))?.storage_key as string;
    expect(key).toMatch(/\.xlsx$/);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await object(key)) as unknown as ExcelJS.Buffer);
    expect(workbook.worksheets.map((s) => s.name)).toEqual(["Orders", "Lines", "Parameters"]);
    const sheet = workbook.getWorksheet("Orders") as ExcelJS.Worksheet;
    expect(sheet.getRow(2).values).toEqual([undefined, 7, "Failed", 330.5]);
    expect(sheet.getRow(2).getCell(3).numFmt).toBe("#,##0.00");
  });

  test("the lines of «Orders» (task O.16, ADR-0140): the order number is a number cell", async () => {
    const lines = {
      name: "Order lines",
      query: { text: "SELECT n AS c0 FROM (VALUES (12), (9)) v(n) ORDER BY n DESC", params: [] },
      columns: [{ field: "sys.order", label: "Order No.", type: "order" }],
      labelled: [],
    } satisfies ExportSheet;
    const id = await insertExport(w, excelJob(lines));
    expect(await runExport({ db: app, files }, ids(w, id))).toMatchObject({ outcome: "done" });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(
      (await object((await rowOf(id))?.storage_key as string)) as unknown as ExcelJS.Buffer,
    );
    const sheet = workbook.getWorksheet("Order lines") as ExcelJS.Worksheet;
    const cell = sheet.getRow(2).getCell(1);
    expect(cell.type).toBe(ExcelJS.ValueType.Number);
    expect([cell.value, cell.numFmt, sheet.getRow(3).getCell(1).value]).toEqual([12, "0", 9]);
  });

  test("an export ordered in Russian: the worker's sheet and line in Russian (ADR-0094 п. 8)", async () => {
    const id = await insertExport(w, excelJob(), { locale: "ru" });
    const result = await runExport({ db: app, files }, ids(w, id));
    expect(result).toMatchObject({ outcome: "done", count: 1 });
    const workbook = new ExcelJS.Workbook();
    const key = (await rowOf(id))?.storage_key as string;
    await workbook.xlsx.load((await object(key)) as unknown as ExcelJS.Buffer);
    expect(workbook.worksheets.map((s) => s.name)).toEqual(["Data", "Параметры"]);
    const params = workbook.getWorksheet("Параметры") as ExcelJS.Worksheet;
    expect(params.getSheetValues().slice(1).at(-1)).toEqual([undefined, "Строк", "1"]);
  });

  test("a repeated run of a done export does nothing; an expired one is not run", async () => {
    const id = await insertExport(w, excelJob());
    await runExport({ db: app, files }, ids(w, id));
    expect(await runExport({ db: app, files }, ids(w, id))).toEqual({ outcome: "skipped" });
    const expired = await insertExport(w, excelJob());
    await query(
      db.ownerUrl,
      `UPDATE report_export SET created_at = now() - interval '8 days', expires_at = now() - interval '1 day' WHERE id = $1`,
      [expired],
    );
    expect(await runExport({ db: app, files }, ids(w, expired))).toEqual({ outcome: "skipped" });
    expect(await runExport({ db: app, files }, ids(w, randomUUID()))).toEqual({
      outcome: "skipped",
    });
    // Another project's context sees no such export.
    expect(await runExport({ db: app, files }, ids(other, id))).toEqual({ outcome: "skipped" });
  });

  test("an export whose runs are used up (a process that crashed each time) fails as stopped", async () => {
    // Left running by a crashed process: the dispatcher hands it out again, its runs are counted.
    const id = await insertExport(w, excelJob(), { status: "running" });
    await query(db.ownerUrl, `UPDATE report_export SET attempts = $2 WHERE id = $1`, [
      id,
      EXPORT_MAX_RUNS - 1,
    ]);
    // One run is left: it runs.
    expect((await runExport({ db: app, files }, ids(w, id))).outcome).toBe("done");
    const crashed = await insertExport(w, excelJob(), { status: "running" });
    await query(db.ownerUrl, `UPDATE report_export SET attempts = $2 WHERE id = $1`, [
      crashed,
      EXPORT_MAX_RUNS,
    ]);
    expect(await runExport({ db: app, files }, ids(w, crashed))).toEqual({ outcome: "stopped" });
    expect(await rowOf(crashed)).toMatchObject({
      status: "failed",
      error: "stopped",
      attempts: EXPORT_MAX_RUNS,
      finished: true,
    });
    // Failed — the dispatcher no longer hands it out.
    const pending = await query(db.appUrl, "SELECT id FROM report_export_pending(100, 0)", []);
    expect(pending.map((r) => r.id)).not.toContain(crashed);
  });

  test("more rows than allowed — refused as too_many_rows; a query over the time — too_heavy", async () => {
    const many = await insertExport(
      w,
      // 2 + 2 rows: each sheet is within the limit of 3, both together are not.
      excelJob({ ...seriesSheet("One", 2), maxRows: 3, more: [seriesSheet("Two", 2)] }),
    );
    const refused = await runExport({ db: app, files }, ids(w, many)).catch((e) => e);
    expect(refused).toBeInstanceOf(ExportRefused);
    expect(refused.code).toBe("too_many_rows");
    const slow = await insertExport(
      w,
      excelJob({
        query: { text: "SELECT pg_sleep($1) AS c0", params: [2] },
        columns: [{ field: "n", label: "N", type: "text" }],
        labelled: [],
      }),
    );
    const heavy = await runExport(
      { db: app, files, limits: { ...EXPORT_LIMITS, timeoutMs: 200 } },
      ids(w, slow),
    ).catch((e) => e);
    expect(heavy).toBeInstanceOf(ExportRefused);
    expect(heavy.code).toBe("too_heavy");
  });
});

describe("a ZIP of photos", () => {
  test("originals named date_outlet_question_N, a missing one left out", async () => {
    const keys = [randomUUID(), randomUUID(), randomUUID(), randomUUID()].map(
      (k) => `${w.project}/2026/10/v/${k}.jpg`,
    );
    for (const [i, key] of keys.slice(0, 3).entries()) {
      await minio.client.send(
        new PutObjectCommand({ Bucket: minio.config.bucket, Key: key, Body: `jpeg-${i}` }),
      );
    }
    const id = await insertExport(w, {
      kind: "zip",
      query: {
        text: `SELECT * FROM (VALUES
                 ('2026-10-20', 'Shop O1', 'shelf_photo', $1::text),
                 ('2026-10-20', 'Shop O1', 'shelf_photo', $2::text),
                 ('2026-10-20', 'Shop O1', 'task', $3::text),
                 ('2026-10-21', 'Shop O1', 'shelf_photo', $4::text))
               AS p (visit_date, outlet_name, question_key, storage_key)`,
        params: [keys[0], keys[3], keys[1], keys[2]],
      },
      maxPhotos: 2000,
    });
    const result = await runExport({ db: app, files }, ids(w, id));
    expect(result).toMatchObject({ outcome: "done", count: 3, missing: 1 });
    const row = await rowOf(id);
    expect(row).toMatchObject({ status: "done", done_count: 3 });
    const entries = readZip(await object(row?.storage_key as string));
    expect(entries.map((e) => [e.name, e.data.toString()])).toEqual([
      ["2026-10-20_Shop-O1_shelf_photo_1.jpg", "jpeg-0"],
      ["2026-10-20_Shop-O1_task_1.jpg", "jpeg-1"],
      ["2026-10-21_Shop-O1_shelf_photo_1.jpg", "jpeg-2"],
    ]);
  });
});

describe("the storage", () => {
  test("a big file goes up by parts", async () => {
    const part = 5 * 1024 * 1024;
    async function* body() {
      for (let i = 0; i < 11; i++) yield new Uint8Array(1024 * 1024).fill(i);
    }
    const key = `exports/${w.project}/big.bin`;
    expect(await files.upload(key, "application/octet-stream", body(), part)).toBe(
      11 * 1024 * 1024,
    );
    const stored = await object(key);
    expect(stored.byteLength).toBe(11 * 1024 * 1024);
    expect(stored[10 * 1024 * 1024]).toBe(10);
    expect(await files.stream(`exports/${w.project}/none.bin`)).toBeUndefined();
  });

  test("a failing body aborts the upload", async () => {
    async function* body() {
      yield new Uint8Array(6 * 1024 * 1024);
      throw new Error("query failed");
    }
    const key = `exports/${w.project}/broken.bin`;
    await expect(
      files.upload(key, "application/octet-stream", body(), 5 * 1024 * 1024),
    ).rejects.toThrow("query failed");
    expect(await files.stream(key)).toBeUndefined();
  });
});

describe("the queue", () => {
  const waitFor = async (id: string, status: string) => {
    for (let i = 0; i < 100; i++) {
      const row = await rowOf(id);
      if (row?.status === status) return row;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`export ${id} did not become ${status}: ${JSON.stringify(await rowOf(id))}`);
  };

  test("the dispatcher queues queued and stalled exports; the worker runs them or fails them", async () => {
    const logger = pino({ level: "silent" });
    const queued = await insertExport(w, excelJob());
    const stalled = await insertExport(w, excelJob(), {
      status: "running",
      updatedAt: new Date(Date.now() - 3_600_000).toISOString(),
    });
    const fresh = await insertExport(w, excelJob(), { status: "running" });
    const refused = await insertExport(
      w,
      excelJob({
        query: { text: "SELECT g AS c0 FROM generate_series(1, 3) g", params: [] },
        columns: [{ field: "n", label: "N", type: "integer" }],
        labelled: [],
        maxRows: 1,
      }),
    );
    const queue = createExportQueue(valkey.url);
    const worker = startExportWorker({ redisUrl: valkey.url, db: app, files, logger });
    const dispatcher = startExportDispatcher({ db: app, queue, logger, pollMs: 200 });
    try {
      await worker.ready();
      await waitFor(queued, "done");
      await waitFor(stalled, "done");
      const failed = await waitFor(refused, "failed");
      expect(failed?.error).toBe("too_many_rows");
      // A running export with a fresh heartbeat is someone else's job: left alone.
      expect((await rowOf(fresh))?.status).toBe("running");
      expect(await dispatcher.dispatch()).toBeGreaterThanOrEqual(0);
    } finally {
      await dispatcher.stop();
      await worker.close();
      await queue.close();
    }
  });

  test("the last failed attempt marks the export failed", async () => {
    const logger = pino({ level: "silent" });
    const broken = await insertExport(
      w,
      excelJob({ query: { text: "SELECT * FROM no_such_table", params: [] } }),
    );
    const captured: string[] = [];
    const queue = createExportQueue(valkey.url, { attempts: 2, backoffMs: 100 });
    const worker = startExportWorker({
      redisUrl: valkey.url,
      db: app,
      files,
      logger,
      errors: {
        captureJobError: (_e, tags) => void captured.push(tags.job),
        close: async () => {},
      },
    });
    try {
      await worker.ready();
      await queue.add([ids(w, broken)]);
      const failed = await waitFor(broken, "failed");
      expect(failed).toMatchObject({ error: "failed", attempts: 2 });
      expect(captured).toEqual(["exports"]);
    } finally {
      await worker.close();
      await queue.close();
    }
  });
});
