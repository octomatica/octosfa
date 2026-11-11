// S3-6 (API part, task 3.5): an outlet created, changed, deactivated and returned in the admin form
// against a migrated Postgres: checks of the fields, the code unique in the project, change_seq for
// devices, the assortment of matrices, access rules in code and RLS under sfa_app.
import { createAppDatabase } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { martEvents, query, type TestDatabase } from "../../../test/db.ts";
import { mobileToken } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";
import { CatalogRepository } from "./repository.ts";

const API = SURFACES.admin.prefix;
const P = IDS.project;

/** Tenant B with its project and a Project admin. */
const B = {
  tenant: "0b000000-0000-4000-8000-000000000001",
  project: "0b000000-0000-4000-8000-000000000002",
  admin: { id: "0c000000-0000-4000-8000-0000000000b1", email: "pa-b@example.test" },
};
/** Outlet of the other project of tenant A (IDS.otherProject). */
const OTHER_PROJECT_OUTLET = "0e000000-0000-4000-8000-0000000000a9";

async function seed(db: TestDatabase): Promise<void> {
  await query(db.ownerUrl, "INSERT INTO tenant (id, name) VALUES ($1, 'Other Client')", [B.tenant]);
  await query(
    db.ownerUrl,
    `INSERT INTO project (id, tenant_id, name, timezone) VALUES ($1, $2, 'B Merch', 'Europe/Berlin')`,
    [B.project, B.tenant],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO "user" (id, email, name, password_hash)
     SELECT $1, $2, 'B admin', password_hash FROM "user" WHERE id = $3`,
    [B.admin.id, B.admin.email, USERS.projectAdmin.id],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
     VALUES ($1, $2, $3, 'project_admin')`,
    [B.tenant, B.project, B.admin.id],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
     VALUES ($1, $2, $3, 'O-1', 'Other project outlet', 'Europe/Warsaw')`,
    [OTHER_PROJECT_OUTLET, IDS.tenant, IDS.otherProject],
  );
}

let h: Harness;
const tokens = { platformAdmin: "", projectAdmin: "", observer: "", supervisor: "", adminB: "" };

async function token(email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${API}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

beforeAll(async () => {
  h = await harness(undefined, { seed });
  tokens.platformAdmin = await token(USERS.platformAdmin.email);
  tokens.projectAdmin = await token(USERS.projectAdmin.email);
  tokens.observer = await token(USERS.observer.email);
  tokens.supervisor = await token(USERS.supervisor.email);
  tokens.adminB = await token(B.admin.email);
});
afterAll(() => h.close());

function call(
  method: "GET" | "POST" | "PATCH",
  url: string,
  payload?: object,
  as = tokens.projectAdmin,
) {
  return h.app.inject({
    method,
    url: `${API}${url}`,
    headers: { authorization: `Bearer ${as}` },
    ...(payload ? { payload } : {}),
  });
}

const create = (payload: object, as?: string, project = P) =>
  call("POST", `/projects/${project}/outlets`, payload, as);
const update = (id: string, payload: object, as?: string, project = P) =>
  call("PATCH", `/projects/${project}/outlets/${id}`, payload, as);

const changeSeq = async (id: string) =>
  Number(
    (
      await query<{ change_seq: string }>(
        h.db.ownerUrl,
        "SELECT change_seq FROM outlet WHERE id = $1",
        [id],
      )
    )[0]?.change_seq,
  );

const csv = (lines: string[]) => Buffer.from(`${lines.join("\n")}\n`).toString("base64");

describe("S3-6: create an outlet", () => {
  test("201 with the fields as sent; the zone by the coordinates; listed with the outlets", async () => {
    const res = await create({
      external_code: " G-1 ",
      name: "Gdańsk shop",
      public_name: "Shop on Długa",
      address: "Długa 1",
      city: "Gdańsk",
      latitude: 54.3487,
      longitude: 18.6539,
      geofence_radius_m: 200,
      attributes: { Format: "Super" },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({
      id: expect.any(String),
      external_code: "G-1",
      name: "Gdańsk shop",
      public_name: "Shop on Długa",
      address: "Długa 1",
      city: "Gdańsk",
      region: null,
      chain: null,
      channel: null,
      latitude: 54.3487,
      longitude: 18.6539,
      geofence_radius_m: 200,
      timezone: "Europe/Warsaw",
      attributes: { Format: "Super" },
      active: true,
      assignees: [],
    });
    const listed = await call("GET", `/projects/${P}/outlets?search=G-1`);
    expect(listed.json().outlets.map((o: { id: string }) => o.id)).toEqual([res.json().id]);
    // ADR-0030: an attribute of the form is described like an import column.
    const attributes = await query(
      h.db.ownerUrl,
      "SELECT key, name FROM outlet_attribute WHERE project_id = $1",
      [P],
    );
    expect(attributes).toEqual([{ key: "Format", name: "Format" }]);
  });

  test("without coordinates — the project's zone; a zone sent is kept", async () => {
    let res = await create({ external_code: "N-1", name: "No coordinates" });
    expect(res.json()).toMatchObject({ timezone: "Europe/Warsaw", latitude: null });
    res = await create({ external_code: "T-1", name: "Tokyo zone", timezone: "Asia/Tokyo" });
    expect(res.json().timezone).toBe("Asia/Tokyo");
  });

  test("the code is unique in the project: 409, nothing is created", async () => {
    const res = await create({ external_code: "G-1", name: "Twin" });
    expect(res.statusCode).toBe(409);
    expect(res.json().message).toBe(
      "body/external_code The project already has an outlet with this code",
    );
    const rows = await query(h.db.ownerUrl, "SELECT 1 FROM outlet WHERE name = 'Twin'");
    expect(rows).toEqual([]);
    // Another project may have the same code.
    expect(
      (await create({ external_code: "G-1", name: "B shop" }, tokens.adminB, B.project)).statusCode,
    ).toBe(201);
  });

  test.each([
    [{ name: "No code" }, "body/external_code"],
    [{ external_code: "X", name: " " }, "body/name The outlet name is required"],
    [{ external_code: "X", name: "X", latitude: 91, longitude: 0 }, "body/latitude"],
    [{ external_code: "X", name: "X", latitude: 0, longitude: -181 }, "body/longitude"],
    [{ external_code: "X", name: "X", latitude: 54 }, "body/longitude Latitude and longitude go"],
    [{ external_code: "X", name: "X", geofence_radius_m: 0 }, "body/geofence_radius_m"],
    [{ external_code: "X", name: "X", geofence_radius_m: 150.5 }, "body/geofence_radius_m"],
    [{ external_code: "X", name: "X", geofence_radius_m: 100_001 }, "body/geofence_radius_m"],
    [{ external_code: "X", name: "X", timezone: "Mars/Olympus" }, "body/timezone Not an IANA"],
    [{ external_code: "X", name: "X", timezone: "Factory" }, "body/timezone Not an IANA"],
    [{ external_code: "X", name: "X", address: "a".repeat(501) }, "body/address"],
    [{ external_code: "X", name: "X", colour: "red" }, "body"],
  ])("refused with 400 at the field: %j", async (payload, message) => {
    const res = await create(payload);
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain(message);
    expect(await query(h.db.ownerUrl, "SELECT 1 FROM outlet WHERE external_code = 'X'")).toEqual(
      [],
    );
  });
});

describe("S3-6: change an outlet", () => {
  let id = "";
  beforeAll(async () => {
    id = (await create({ external_code: "E-1", name: "Edit me", city: "Gdańsk" })).json().id;
  });

  test("a field left out keeps its value; the change moves change_seq for devices", async () => {
    const before = await changeSeq(id);
    const res = await update(id, { address: "Nowa 2", geofence_radius_m: 120 });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      external_code: "E-1",
      name: "Edit me",
      address: "Nowa 2",
      city: "Gdańsk",
      geofence_radius_m: 120,
    });
    expect(await changeSeq(id)).toBeGreaterThan(before);
    // ADR-0062 п. 8: this outlet, for `dim_outlet` (one event at creation, one now).
    expect(await martEvents(h.db.ownerUrl, { mentions: id })).toEqual([
      { kind: "outlet_changed", project_id: expect.any(String), payload: { outlet_ids: [id] } },
      { kind: "outlet_changed", project_id: expect.any(String), payload: { outlet_ids: [id] } },
    ]);
  });

  test("the same values again: not written, change_seq stays (RFC-1)", async () => {
    const before = await changeSeq(id);
    const res = await update(id, { address: " Nowa 2 ", city: "Gdańsk", attributes: {} });
    expect(res.statusCode).toBe(200);
    expect(await changeSeq(id)).toBe(before);
    expect(await martEvents(h.db.ownerUrl, { mentions: id })).toHaveLength(2);
  });

  test("null clears; new coordinates give a new zone unless one is sent", async () => {
    let res = await update(id, { address: null, latitude: 50.4501, longitude: 30.5234 });
    expect(res.json()).toMatchObject({ address: null, timezone: "Europe/Kyiv" });
    res = await update(id, { timezone: "Europe/Warsaw" });
    expect(res.json().timezone).toBe("Europe/Warsaw");
    // Without the field the zone stays while the coordinates do not change (ADR-0003).
    res = await update(id, { name: "Edited" });
    expect(res.json()).toMatchObject({ name: "Edited", timezone: "Europe/Warsaw" });
    res = await update(id, { timezone: null });
    expect(res.json().timezone).toBe("Europe/Kyiv");
    res = await update(id, { latitude: null, longitude: null });
    expect(res.json()).toMatchObject({
      latitude: null,
      longitude: null,
      timezone: "Europe/Warsaw",
    });
  });

  test("attributes are replaced as a whole", async () => {
    let res = await update(id, { attributes: { Format: "Hyper", Size: "L" } });
    expect(res.json().attributes).toEqual({ Format: "Hyper", Size: "L" });
    res = await update(id, { attributes: { Size: "XL", Format: "" } });
    expect(res.json().attributes).toEqual({ Size: "XL" });
  });

  test("the code can change; a code of another outlet: 409, nothing changes", async () => {
    let res = await update(id, { external_code: "G-1", name: "Stolen code" });
    expect(res.statusCode).toBe(409);
    expect((await call("GET", `/projects/${P}/outlets/${id}`)).json().name).toBe("Edited");
    res = await update(id, { external_code: "E-2" });
    expect(res.statusCode).toBe(200);
    expect(res.json().external_code).toBe("E-2");
    // The own code is not «taken».
    expect((await update(id, { external_code: "E-2" })).statusCode).toBe(200);
  });

  test("refused fields: 400 and the outlet stays as it was", async () => {
    const before = await changeSeq(id);
    for (const payload of [
      { name: "" },
      { latitude: 54.35 },
      { geofence_radius_m: -1 },
      { timezone: "Mars/Olympus" },
      { attributes: { "": "x" } },
      { attributes: { city: "Sopot" } },
      { id: OTHER_PROJECT_OUTLET },
    ]) {
      expect((await update(id, payload)).statusCode).toBe(400);
    }
    expect(await changeSeq(id)).toBe(before);
  });

  test("an outlet of another project, or none: 404", async () => {
    expect((await update(OTHER_PROJECT_OUTLET, { name: "Mine now" })).statusCode).toBe(404);
    expect((await update("0e000000-0000-4000-8000-0000000000ff", { name: "X" })).statusCode).toBe(
      404,
    );
  });
});

describe("S3-6: deactivate and return; what the field worker gets", () => {
  let id = "";
  let worker = "";
  beforeAll(async () => {
    id = (await create({ external_code: "D-1", name: "To deactivate" })).json().id;
    const assigned = await call("POST", `/projects/${P}/assignments`, {
      user_id: USERS.fieldWorker.id,
      outlet_ids: [id],
    });
    expect(assigned.json()).toEqual({ changed: 1 });
    worker = await mobileToken(h, USERS.fieldWorker.email);
  });

  const pulled = async () => {
    const res = await h.app.inject({
      method: "POST",
      url: `${SURFACES.mobile.prefix}/projects/${P}/sync/pull`,
      headers: { authorization: `Bearer ${worker}` },
      payload: { streams: { outlets: { cursor: null } } },
    });
    expect(res.statusCode).toBe(200);
    const records = res.json().streams.outlets.records as { id: string; active: boolean }[];
    return records.find((r) => r.id === id);
  };

  test("the new assigned outlet reaches the field worker", async () => {
    expect(await pulled()).toMatchObject({ active: true });
  });

  test("deactivated: kept with its assignment, sent to the device as inactive, not assignable", async () => {
    const res = await update(id, { active: false });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ active: false, assignees: [{ id: USERS.fieldWorker.id }] });
    expect(await pulled()).toMatchObject({ active: false });
    const assign = await call("POST", `/projects/${P}/assignments`, {
      user_id: USERS.twoProjects.id,
      outlet_ids: [id],
    });
    expect(assign.statusCode).toBe(400);
  });

  test("returned: active again for the same field worker", async () => {
    expect((await update(id, { active: true })).json().active).toBe(true);
    expect(await pulled()).toMatchObject({ active: true });
  });
});

describe("S3-6: the assortment of matrices follows the outlet's fields", () => {
  test("a city rule matches the new outlet and stops matching after the city changes", async () => {
    let res = await call("POST", `/projects/${P}/products/import`, {
      format: "csv",
      content_base64: csv(["external_code,name", "SKU-1,Water"]),
    });
    expect(res.statusCode).toBe(200);
    res = await call("POST", `/projects/${P}/product-lists`, {
      key: "city_matrix",
      name: "City matrix",
      kind: "matrix",
    });
    const list = res.json().id;
    res = await call("POST", `/projects/${P}/product-lists/${list}/import`, {
      format: "csv",
      content_base64: csv(["city,product_code", "Sopot,SKU-1"]),
    });
    expect(res.statusCode).toBe(200);

    const id = (await create({ external_code: "S-1", name: "Sopot shop", city: "Sopot" })).json()
      .id;
    const assortment = async () => {
      const r = await call("GET", `/projects/${P}/outlets/${id}/assortment`);
      const lists = r.json() as { list: { key: string }; products: { external_code: string }[] }[];
      return lists.find((l) => l.list.key === "city_matrix")?.products.map((p) => p.external_code);
    };
    expect(await assortment()).toEqual(["SKU-1"]);
    await update(id, { city: "Gdynia" });
    expect(await assortment()).toEqual([]);
    await update(id, { city: "Sopot", active: false });
    expect(await assortment()).toEqual([]);
  });
});

describe("access", () => {
  test("observer and supervisor may not create or change outlets: 403", async () => {
    for (const who of [tokens.observer, tokens.supervisor]) {
      expect((await create({ external_code: "R-1", name: "R" }, who)).statusCode).toBe(403);
      expect((await update(OTHER_PROJECT_OUTLET, { name: "R" }, who)).statusCode).toBe(403);
    }
  });

  test("Project admin of another tenant or project: 404", async () => {
    expect((await create({ external_code: "R-1", name: "R" }, tokens.adminB)).statusCode).toBe(404);
    expect(
      (await create({ external_code: "R-1", name: "R" }, undefined, IDS.otherProject)).statusCode,
    ).toBe(404);
    expect(
      (await update(OTHER_PROJECT_OUTLET, { name: "R" }, undefined, IDS.otherProject)).statusCode,
    ).toBe(404);
  });

  test("Platform admin manages the outlets of any project", async () => {
    const res = await create({ external_code: "PA-1", name: "By platform" }, tokens.platformAdmin);
    expect(res.statusCode).toBe(201);
    const changed = await update(res.json().id, { active: false }, tokens.platformAdmin);
    expect(changed.json().active).toBe(false);
  });
});

describe("isolation: RLS alone hides other projects and tenants", () => {
  test("under the context of another tenant or project the outlet is not found", async () => {
    const appDb = createAppDatabase(h.db.appUrl);
    try {
      const repository = new CatalogRepository(appDb);
      const [own] = await query<{ id: string }>(
        h.db.ownerUrl,
        "SELECT id FROM outlet WHERE project_id = $1 LIMIT 1",
        [P],
      );
      const contexts = [
        { tenantId: B.tenant, projectId: P, userId: B.admin.id },
        { tenantId: IDS.tenant, projectId: IDS.otherProject, userId: USERS.projectAdmin.id },
      ];
      for (const ctx of contexts) {
        expect(await repository.transaction(ctx, (tx) => tx.outletById(own?.id ?? ""))).toBe(
          undefined,
        );
      }
    } finally {
      await appDb.close();
    }
  });
});
