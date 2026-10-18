// Task 1.4, S1-2 and S1-P1: publication of visit configs over the admin API against a migrated
// Postgres (Testcontainers): checks of RFC-2, versions, rights and isolation (RLS).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";
import type { ProjectAccess } from "../projects/index.ts";

const API = SURFACES.admin.prefix;
const fixtures = resolve(import.meta.dirname, "../../../../../contracts/fixtures");
// biome-ignore lint/suspicious/noExplicitAny: tests edit raw documents freely
type Doc = any;
const slice1 = (): Doc =>
  JSON.parse(readFileSync(resolve(fixtures, "configs/slice1_visit.json"), "utf8"));
const standard = (): Doc =>
  JSON.parse(readFileSync(resolve(fixtures, "configs/standard_visit.json"), "utf8"));

/** Tenant B with its project and a Project admin of its own. */
const B = {
  tenant: "0b000000-0000-4000-8000-000000000001",
  project: "0b000000-0000-4000-8000-000000000002",
  admin: { id: "0c000000-0000-4000-8000-0000000000b1", email: "pa-b@example.test" },
};

async function seedB(db: TestDatabase): Promise<void> {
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
}

async function token(h: Harness, email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${API}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

const versionsUrl = (projectId: string) => `${API}/projects/${projectId}/config-versions`;

function list(h: Harness, accessToken: string, projectId = IDS.project) {
  return h.app.inject({
    method: "GET",
    url: versionsUrl(projectId),
    headers: { authorization: `Bearer ${accessToken}` },
  });
}

function get(h: Harness, accessToken: string, version: number | string, projectId = IDS.project) {
  return h.app.inject({
    method: "GET",
    url: `${versionsUrl(projectId)}/${version}`,
    headers: { authorization: `Bearer ${accessToken}` },
  });
}

function publish(h: Harness, accessToken: string, document: unknown, projectId = IDS.project) {
  return h.app.inject({
    method: "POST",
    url: versionsUrl(projectId),
    headers: { authorization: `Bearer ${accessToken}` },
    payload: { document },
  });
}

let h: Harness;
const tokens = { platformAdmin: "", projectAdmin: "", observer: "", supervisor: "", adminB: "" };

beforeAll(async () => {
  h = await harness(undefined, { seed: seedB });
  tokens.platformAdmin = await token(h, USERS.platformAdmin.email);
  tokens.projectAdmin = await token(h, USERS.projectAdmin.email);
  tokens.observer = await token(h, USERS.observer.email);
  tokens.supervisor = await token(h, USERS.supervisor.email);
  tokens.adminB = await token(h, B.admin.email);
});
afterAll(() => h.close());

describe("S1-2: a template is published by uploading JSON", () => {
  test("nothing published yet: no current version", async () => {
    const res = await list(h, tokens.projectAdmin);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ current_version: null, versions: [] });
  });

  test("errors of every kind: 422 with paths in the document, nothing published", async () => {
    const broken = slice1();
    delete broken.templates[0].blocks[0].title;
    const schema = await publish(h, tokens.projectAdmin, broken);
    expect(schema.statusCode).toBe(422);
    expect(schema.json()).toEqual({
      statusCode: 422,
      error: "Unprocessable Entity",
      message: "The document cannot be published",
      issues: [
        {
          path: "templates.0.blocks.0.title",
          code: "schema",
          message: "Invalid input: expected string, received undefined",
        },
      ],
    });

    const repeated = slice1();
    repeated.templates[0].blocks[1].questions[1].key = "display_ok";
    repeated.templates[0].blocks[1].questions[0] = {
      key: "price",
      type: "money",
      label: "Price",
    };
    const res = await publish(h, tokens.projectAdmin, repeated);
    expect(res.statusCode).toBe(422);
    expect(res.json().issues).toEqual([
      {
        path: "templates.0.blocks.1.questions.0.type",
        code: "unsupported",
        message: "Only boolean and photo questions can be published for now",
      },
    ]);
    repeated.templates[0].blocks[1].questions[0] = {
      key: "display_ok",
      type: "boolean",
      label: "D",
    };
    const dup = await publish(h, tokens.projectAdmin, repeated);
    expect(dup.json().issues.map((i: { code: string }) => i.code)).toEqual(["duplicate_key"]);

    const everything = await publish(h, tokens.projectAdmin, standard());
    expect(everything.statusCode).toBe(422);
    expect(everything.json().issues.length).toBeGreaterThan(1);

    expect((await list(h, tokens.projectAdmin)).json()).toEqual({
      current_version: null,
      versions: [],
    });
  });

  test("the slice 1 template becomes version 1, current; the server stamps the document", async () => {
    const file = slice1();
    file.config_version = 42;
    file.published_at = "2020-01-01T00:00:00Z";
    const res = await publish(h, tokens.projectAdmin, file);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({
      version: 1,
      published_at: "2026-10-15T08:00:00.000Z",
      published_by: USERS.projectAdmin.id,
    });
    expect(
      h.sink.lines.find((l) => l.event === "config.published" && l.version === 1),
    ).toMatchObject({ project_id: IDS.project, user_id: USERS.projectAdmin.id });

    const versions = await list(h, tokens.projectAdmin);
    expect(versions.json()).toEqual({ current_version: 1, versions: [res.json()] });

    const exported = await get(h, tokens.projectAdmin, 1);
    expect(exported.statusCode).toBe(200);
    const { document } = exported.json();
    expect(document).toMatchObject({
      ...slice1(),
      config_version: 1,
      published_at: "2026-10-15T08:00:00.000Z",
    });
    // Defaults of the schema are stored explicitly.
    expect(document.templates[0].allow_unplanned).toBe(false);

    const [row] = await query(
      h.db.ownerUrl,
      "SELECT current_config_version_id IS NOT NULL AS linked FROM project WHERE id = $1",
      [IDS.project],
    );
    expect(row).toEqual({ linked: true });
  });

  test("a failed upload leaves the current version as it was", async () => {
    const res = await publish(h, tokens.projectAdmin, standard());
    expect(res.statusCode).toBe(422);
    expect((await list(h, tokens.projectAdmin)).json().current_version).toBe(1);
  });
});

describe("S1-P1: versions are immutable", () => {
  test("a new file makes version N+1; version N is unchanged and available by number", async () => {
    const before = (await get(h, tokens.projectAdmin, 1)).json();
    h.advance(3600);
    // Access tokens live 15 minutes on the moved clock.
    for (const [name, email] of [
      ["platformAdmin", USERS.platformAdmin.email],
      ["projectAdmin", USERS.projectAdmin.email],
      ["observer", USERS.observer.email],
      ["supervisor", USERS.supervisor.email],
      ["adminB", B.admin.email],
    ] as const) {
      tokens[name] = await token(h, email);
    }
    const next = slice1();
    next.templates[0].title = "Slice 1 visit, v2";
    next.templates[0].blocks[1].questions.push({ key: "fridge_ok", type: "boolean", label: "F" });
    const res = await publish(h, tokens.projectAdmin, next);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ version: 2, published_at: "2026-10-15T09:00:00.000Z" });

    const versions = (await list(h, tokens.projectAdmin)).json();
    expect(versions.current_version).toBe(2);
    expect(versions.versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
    expect((await get(h, tokens.projectAdmin, 1)).json()).toEqual(before);
    expect((await get(h, tokens.projectAdmin, 2)).json().document.templates[0].title).toBe(
      "Slice 1 visit, v2",
    );
  });

  test("a key that changed its type against an earlier version is rejected", async () => {
    const changed = slice1();
    // `fridge_ok` was boolean in version 2 only; `display_ok` — boolean since version 1.
    changed.templates[0].blocks[1].questions = [
      { key: "fridge_ok", type: "photo", label: "Fridge" },
    ];
    changed.templates[1].blocks[0].key = "display_ok";
    const res = await publish(h, tokens.projectAdmin, changed);
    expect(res.statusCode).toBe(422);
    expect(res.json().issues).toEqual([
      {
        path: "templates.0.blocks.1.questions.0.key",
        code: "key_type_changed",
        message:
          'Key "fridge_ok" was a boolean question in version 2; a key never changes its type, use a new key',
      },
      {
        path: "templates.1.blocks.0.key",
        code: "key_type_changed",
        message:
          'Key "display_ok" was a boolean question in version 1; a key never changes its type, use a new key',
      },
    ]);
    expect((await list(h, tokens.projectAdmin)).json().current_version).toBe(2);
  });

  test("a removed question may come back later with the same type", async () => {
    const without = slice1();
    const res = await publish(h, tokens.projectAdmin, without);
    expect(res.json().version).toBe(3);
    const back = slice1();
    back.templates[0].blocks[1].questions.push({ key: "fridge_ok", type: "boolean", label: "F" });
    expect((await publish(h, tokens.projectAdmin, back)).json().version).toBe(4);
  });

  test("simultaneous publications get consecutive versions", async () => {
    const results = await Promise.all([
      publish(h, tokens.projectAdmin, slice1()),
      publish(h, tokens.platformAdmin, slice1()),
    ]);
    expect(results.map((r) => r.statusCode)).toEqual([201, 201]);
    expect(results.map((r) => r.json().version).sort()).toEqual([5, 6]);
    expect((await list(h, tokens.projectAdmin)).json().current_version).toBe(6);
  });
});

describe("requests", () => {
  test("the document must be a JSON object", async () => {
    expect((await publish(h, tokens.projectAdmin, [slice1()])).statusCode).toBe(400);
    expect((await publish(h, tokens.projectAdmin, "text")).statusCode).toBe(400);
    const noBody = await h.app.inject({
      method: "POST",
      url: versionsUrl(IDS.project),
      headers: { authorization: `Bearer ${tokens.projectAdmin}` },
      payload: {},
    });
    expect(noBody.statusCode).toBe(400);
  });

  test("a version that does not exist: 404; not a number: 400", async () => {
    expect((await get(h, tokens.projectAdmin, 99)).statusCode).toBe(404);
    expect((await get(h, tokens.projectAdmin, "latest")).statusCode).toBe(400);
    expect((await get(h, tokens.projectAdmin, 99_999_999_999)).statusCode).toBe(400);
  });

  test("signed out: 401", async () => {
    const res = await h.app.inject({ method: "GET", url: versionsUrl(IDS.project) });
    expect(res.statusCode).toBe(401);
  });
});

describe("rights: Platform admin and Project admin publish", () => {
  test("Platform admin publishes into any project", async () => {
    const res = await publish(h, tokens.platformAdmin, slice1(), IDS.otherProject);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ version: 1, published_by: USERS.platformAdmin.id });
  });

  test.each(["observer", "supervisor"] as const)(
    "%s sees versions but does not publish",
    async (role) => {
      expect((await list(h, tokens[role])).statusCode).toBe(200);
      expect((await get(h, tokens[role], 1)).statusCode).toBe(200);
      const res = await publish(h, tokens[role], slice1());
      expect(res.statusCode).toBe(403);
      expect(res.json().message).toBe("Only Platform admin and Project admin publish");
    },
  );

  test("a project without the user's membership: 404", async () => {
    // The Project admin of IDS.project is not a member of IDS.otherProject.
    expect((await list(h, tokens.projectAdmin, IDS.otherProject)).statusCode).toBe(404);
    expect((await publish(h, tokens.projectAdmin, slice1(), IDS.otherProject)).statusCode).toBe(
      404,
    );
  });

  test("a project that does not exist: 404 for Platform admin too", async () => {
    const missing = "0a000000-0000-4000-8000-0000000000ff";
    expect((await list(h, tokens.platformAdmin, missing)).statusCode).toBe(404);
    expect((await publish(h, tokens.platformAdmin, slice1(), missing)).statusCode).toBe(404);
  });
});

describe("isolation between clients", () => {
  test("Project admin of B: client A's versions are 404", async () => {
    expect((await list(h, tokens.adminB, IDS.project)).statusCode).toBe(404);
    expect((await get(h, tokens.adminB, 1, IDS.project)).statusCode).toBe(404);
    expect((await publish(h, tokens.adminB, slice1(), IDS.project)).statusCode).toBe(404);
  });

  describe("with the checks in code switched off, RLS alone hides client A", () => {
    /** Says the user is Project admin of any project, in the tenant of their own membership. */
    const letEverythingThrough: ProjectAccess = {
      canManageTenants: () => false,
      projectsOf: () => undefined,
      tenantOfProject: (user) => user.memberships[0]?.tenantId,
      roleInProject: (user) => {
        const [m] = user.memberships;
        return m ? { tenantId: m.tenantId, role: "project_admin" } : undefined;
      },
    };
    let open: Harness;
    let bToken: string;
    beforeAll(async () => {
      open = await harness(undefined, { seed: seedB, access: letEverythingThrough });
      bToken = await token(open, B.admin.email);
      const paToken = await token(open, USERS.projectAdmin.email);
      expect((await publish(open, paToken, slice1())).statusCode).toBe(201);
    });
    afterAll(() => open.close());

    test("list, export and publish into A's project: 404, nothing of A", async () => {
      const listed = await list(open, bToken, IDS.project);
      expect(listed.statusCode).toBe(404);
      const exported = await get(open, bToken, 1, IDS.project);
      expect(exported.statusCode).toBe(404);
      expect(exported.body).not.toContain("slice1_visit");
      expect((await publish(open, bToken, slice1(), IDS.project)).statusCode).toBe(404);
      const rows = await query(
        open.db.ownerUrl,
        "SELECT version FROM config_version WHERE project_id = $1",
        [IDS.project],
      );
      expect(rows).toEqual([{ version: 1 }]);
    });

    test("the switched-off checks are really off: a project of the own client without membership opens", async () => {
      const paToken = await token(open, USERS.projectAdmin.email);
      expect((await publish(open, paToken, slice1(), IDS.otherProject)).statusCode).toBe(201);
    });
  });
});
