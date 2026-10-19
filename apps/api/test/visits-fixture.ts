// Accepted visits with photo metadata, written as the schema owner (tests of `visits`): fixed
// rows for photo upload and reading; acceptance itself is tested in `upload.test.ts`.
import { expect } from "vitest";
import { SURFACES } from "../src/app.ts";
import { DEVICE, type Harness, IDS, PASSWORD, USERS } from "./auth-fixture.ts";
import { query, type TestDatabase } from "./db.ts";

/** Tenant B with one project and a field worker of its own (isolation, S1-11). */
export const B = {
  tenant: "0b000000-0000-4000-8000-000000000001",
  project: "0b000000-0000-4000-8000-000000000002",
  worker: { id: "0c000000-0000-4000-8000-0000000000b5", email: "worker-b@example.test" },
};

export const OUTLET = {
  a: "0d000000-0000-4000-8000-00000000000a",
  b: "0d000000-0000-4000-8000-00000000000b",
};

export const VISIT = {
  /** Field worker of project A, 2026-10-15. */
  worker: "0e000000-0000-4000-8000-000000000001",
  /** Same field worker, 2026-10-16. */
  workerNextDay: "0e000000-0000-4000-8000-000000000002",
  /** Supervisor of project A (another author). */
  supervisor: "0e000000-0000-4000-8000-000000000003",
  /** Field worker of tenant B, 2026-10-16. */
  b: "0e000000-0000-4000-8000-0000000000b1",
};

export const PHOTO = {
  /** Two photos of VISIT.worker; `shared` also exists in project B under the same id. */
  first: "0f000000-0000-4000-8000-000000000001",
  shared: "0f000000-0000-4000-8000-000000000002",
  /** Photo of the supervisor's visit. */
  supervisor: "0f000000-0000-4000-8000-000000000003",
  /** Photo only in project B. */
  onlyB: "0f000000-0000-4000-8000-0000000000b1",
};

/** RFC-1 key `{project}/{yyyy}/{mm}/{visit}/{photo}.jpg`. */
export const storageKey = (project: string, localDate: string, visit: string, photo: string) =>
  `${project}/${localDate.slice(0, 4)}/${localDate.slice(5, 7)}/${visit}/${photo}.jpg`;

/** Project A keeps photos 6 months (not the default 12, to see the setting applied). */
export const RETENTION_MONTHS_A = 6;

async function visit(
  db: TestDatabase,
  v: { tenant: string; project: string; id: string; user: string; outlet: string; date: string },
) {
  await query(
    db.ownerUrl,
    `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version, template_key, status,
                        started_at, finished_at, started_latitude, started_longitude,
                        started_accuracy_m, local_date, device_time, received_at, content_hash)
     VALUES ($1, $2, $3, $4, $5, 1, 'slice1_visit', 'completed', $6::date + time '09:00' AT TIME ZONE 'UTC',
             $6::date + time '09:20' AT TIME ZONE 'UTC', 52.23, 21.01, 8, $6::date, $6::date + time '09:21',
             $6::date + time '09:22', $7)`,
    [v.id, v.tenant, v.project, v.user, v.outlet, v.date, `h-${v.id}`],
  );
}

async function photo(
  db: TestDatabase,
  p: { tenant: string; project: string; visit: string; id: string; date: string; key: string },
) {
  await query(
    db.ownerUrl,
    `INSERT INTO photo (id, tenant_id, project_id, visit_id, local_date, question_key, storage_key,
                        taken_at, source)
     VALUES ($1, $2, $3, $4, $5::date, $6, $7, $5::date + time '09:05', 'camera')`,
    [
      p.id,
      p.tenant,
      p.project,
      p.visit,
      p.date,
      p.key,
      storageKey(p.project, p.date, p.visit, p.id),
    ],
  );
}

/** Seeds tenant B, outlets, config version 1, visits and pending photos in A and B. */
export async function seedVisits(db: TestDatabase): Promise<void> {
  await query(db.ownerUrl, "INSERT INTO tenant (id, name) VALUES ($1, 'Other Client')", [B.tenant]);
  await query(
    db.ownerUrl,
    `INSERT INTO project (id, tenant_id, name, timezone) VALUES ($1, $2, 'B Merch', 'Europe/Berlin')`,
    [B.project, B.tenant],
  );
  await query(db.ownerUrl, "UPDATE project SET photo_retention_months = $2 WHERE id = $1", [
    IDS.project,
    RETENTION_MONTHS_A,
  ]);
  await query(
    db.ownerUrl,
    `INSERT INTO "user" (id, email, name, password_hash)
     SELECT $1, $2, 'Worker B', password_hash FROM "user" WHERE id = $3`,
    [B.worker.id, B.worker.email, USERS.fieldWorker.id],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
     VALUES ($1, $2, $3, 'field_worker')`,
    [B.tenant, B.project, B.worker.id],
  );
  const projects = [
    { tenant: IDS.tenant, project: IDS.project, outlet: OUTLET.a, zone: "Europe/Warsaw" },
    { tenant: B.tenant, project: B.project, outlet: OUTLET.b, zone: "Europe/Berlin" },
  ];
  for (const p of projects) {
    await query(
      db.ownerUrl,
      `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
       VALUES ($1, $2, $3, 'O-1', 'Outlet', $4)`,
      [p.outlet, p.tenant, p.project, p.zone],
    );
    await query(
      db.ownerUrl,
      `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
       VALUES ($1, $2, 1, '{}', $3)`,
      [p.tenant, p.project, USERS.projectAdmin.id],
    );
  }
  const a = { tenant: IDS.tenant, project: IDS.project, outlet: OUTLET.a };
  await visit(db, { ...a, id: VISIT.worker, user: USERS.fieldWorker.id, date: "2026-10-15" });
  await visit(db, {
    ...a,
    id: VISIT.workerNextDay,
    user: USERS.fieldWorker.id,
    date: "2026-10-16",
  });
  await visit(db, { ...a, id: VISIT.supervisor, user: USERS.supervisor.id, date: "2026-10-15" });
  const b = { tenant: B.tenant, project: B.project, outlet: OUTLET.b };
  // Another date: the primary key of `photo` is (local_date, id) across all projects, so the same
  // photo id on the same date in two projects cannot exist.
  await visit(db, { ...b, id: VISIT.b, user: B.worker.id, date: "2026-10-16" });

  const inA = { ...a, date: "2026-10-15" };
  await photo(db, { ...inA, visit: VISIT.worker, id: PHOTO.first, key: "shelf_photo_before" });
  await photo(db, { ...inA, visit: VISIT.worker, id: PHOTO.shared, key: "shelf_photo_after" });
  await photo(db, {
    ...inA,
    visit: VISIT.supervisor,
    id: PHOTO.supervisor,
    key: "shelf_photo_before",
  });
  const inB = { ...b, date: "2026-10-16", visit: VISIT.b, key: "shelf_photo_before" };
  await photo(db, { ...inB, id: PHOTO.shared });
  await photo(db, { ...inB, id: PHOTO.onlyB });
  await query(
    db.ownerUrl,
    `INSERT INTO answer (tenant_id, project_id, visit_id, local_date, question_key, value)
     VALUES ($1, $2, $3, '2026-10-15', 'planogram_ok', 'true'),
            ($1, $2, $3, '2026-10-15', 'shelf_photo_before', $4)`,
    [IDS.tenant, IDS.project, VISIT.worker, JSON.stringify([PHOTO.first])],
  );
}

/** Mobile access token of a user (all test users share PASSWORD). */
export async function mobileToken(h: Harness, email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${SURFACES.mobile.prefix}/auth/login`,
    payload: { email, password: PASSWORD, device: DEVICE },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}
