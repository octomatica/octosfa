// Task 1.12: the demo set (demo/) goes through the outlet import (1.5) and the publication of the
// visit template (1.4) over the admin API against a migrated Postgres, as on staging.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../test/auth-fixture.ts";
import { query } from "../test/db.ts";
import { SURFACES } from "./app.ts";

const API = SURFACES.admin.prefix;
const demo = (file: string) => readFileSync(resolve(import.meta.dirname, "../../../demo", file));

let h: Harness;
let token = "";
/** Answer to the import of the CSV; both tests of the outlets start from it. */
let csvImport: { statusCode: number; body: unknown };

function call(method: "GET" | "POST" | "PUT", url: string, payload?: object) {
  return h.app.inject({
    method,
    url: `${API}${url}`,
    headers: { authorization: `Bearer ${token}` },
    ...(payload ? { payload } : {}),
  });
}

const importFile = (file: string, format: "csv" | "xlsx") =>
  call("POST", `/projects/${IDS.project}/outlets/import`, {
    format,
    content_base64: demo(file).toString("base64"),
  });

beforeAll(async () => {
  h = await harness();
  const res = await h.app.inject({
    method: "POST",
    url: `${API}/auth/login`,
    payload: { email: USERS.projectAdmin.email, password: PASSWORD },
  });
  token = res.json().access_token;
  const imported = await importFile("outlets.csv", "csv");
  csvImport = { statusCode: imported.statusCode, body: imported.json() };
});
afterAll(() => h.close());

describe("demo outlets", () => {
  test("the CSV imports without errors: ~300 outlets in one region, some without coordinates", async () => {
    expect(csvImport).toEqual({
      statusCode: 200,
      body: { created: 300, updated: 0, unchanged: 0, errors: [] },
    });

    const rows = await query<{
      name: string;
      region: string;
      latitude: number | null;
      longitude: number | null;
      timezone: string;
    }>(
      h.db.ownerUrl,
      "SELECT name, region, latitude, longitude, timezone FROM outlet WHERE project_id = $1",
      [IDS.project],
    );
    expect(new Set(rows.map((r) => r.region))).toEqual(new Set(["Pomorskie"]));
    // The list on acceptance shows no two equal rows.
    expect(new Set(rows.map((r) => r.name)).size).toBe(300);
    // By coordinates or, without them, the project's zone (ADR-0003): Warsaw either way.
    expect(new Set(rows.map((r) => r.timezone))).toEqual(new Set(["Europe/Warsaw"]));
    const located = rows.filter((r) => r.latitude !== null);
    expect(rows.length - located.length).toBeGreaterThan(10);
    for (const r of located) {
      expect(r.latitude).toBeGreaterThan(53.9);
      expect(r.latitude).toBeLessThan(54.7);
      expect(r.longitude).toBeGreaterThan(16.9);
      expect(r.longitude).toBeLessThan(18.9);
    }

    const attributes = await query(
      h.db.ownerUrl,
      "SELECT key FROM outlet_attribute WHERE project_id = $1 ORDER BY key",
      [IDS.project],
    );
    expect(attributes).toEqual([{ key: "Category" }, { key: "Format" }]);
  });

  test("the XLSX holds the same outlets: nothing changes after the CSV", async () => {
    const res = await importFile("outlets.xlsx", "xlsx");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ created: 0, updated: 0, unchanged: 300, errors: [] });
  });
});

describe("demo visit template", () => {
  test("uploaded into the draft, publishes as version 1 with the four questions of slice 1", async () => {
    const document = JSON.parse(demo("visit-template.json").toString("utf8"));
    const saved = await call("PUT", `/projects/${IDS.project}/config-draft`, {
      revision: 0,
      document,
    });
    expect(saved.statusCode).toBe(200);
    const res = await call("POST", `/projects/${IDS.project}/config-draft/publish`, {
      revision: saved.json().revision,
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ version: 1 });
    const versions = await call("GET", `/projects/${IDS.project}/config-versions`);
    expect(versions.json().current_version).toBe(1);

    const current = await call("GET", `/projects/${IDS.project}/config-versions/1`);
    const [template] = current.json().document.templates;
    // The app starts a visit only from a template allowed outside a plan (no plans until slice 4).
    expect(template.allow_unplanned).toBe(true);
    expect(
      template.blocks.flatMap((b: { questions: { label: string; type: string }[] }) =>
        b.questions.map((q) => [q.label, q.type]),
      ),
    ).toEqual([
      ["Shelf photo before", "photo"],
      ["Planogram compliant?", "boolean"],
      ["POS materials present?", "boolean"],
      ["Shelf photo after", "photo"],
    ]);
  });
});
