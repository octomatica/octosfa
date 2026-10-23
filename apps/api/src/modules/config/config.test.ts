// Task 1.4, S1-2 and S1-P1; task 2.8, S2-7, S2-8 and ADR-0028: the draft of a visit config and its
// publication over the admin API against a migrated Postgres (Testcontainers): revisions, revert,
// checks of RFC-2 with the project catalog, change summary, versions, rights and isolation (RLS).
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

const draftUrl = (projectId: string) => `${API}/projects/${projectId}/config-draft`;

function readDraft(h: Harness, accessToken: string, projectId = IDS.project) {
  return h.app.inject({
    method: "GET",
    url: draftUrl(projectId),
    headers: { authorization: `Bearer ${accessToken}` },
  });
}

function saveDraft(
  h: Harness,
  accessToken: string,
  revision: number,
  document: unknown,
  projectId = IDS.project,
) {
  return h.app.inject({
    method: "PUT",
    url: draftUrl(projectId),
    headers: { authorization: `Bearer ${accessToken}` },
    payload: { revision, document },
  });
}

function draftAction(
  h: Harness,
  accessToken: string,
  action: "revert" | "publish",
  revision: number,
  projectId = IDS.project,
) {
  return h.app.inject({
    method: "POST",
    url: `${draftUrl(projectId)}/${action}`,
    headers: { authorization: `Bearer ${accessToken}` },
    payload: { revision },
  });
}

/** Revision of the draft as the user reads it; a project the user may not see — 0. */
async function revisionOf(h: Harness, accessToken: string, projectId: string): Promise<number> {
  const res = await readDraft(h, accessToken, projectId);
  return res.statusCode === 200 ? res.json().revision : 0;
}

/**
 * Uploads `document` into the draft and publishes it: what the «Visit template» page does with a
 * file. Returns the response of the publication, or of the save if it failed.
 */
async function publish(
  h: Harness,
  accessToken: string,
  document: unknown,
  projectId = IDS.project,
) {
  const saved = await saveDraft(
    h,
    accessToken,
    await revisionOf(h, accessToken, projectId),
    document,
    projectId,
  );
  if (saved.statusCode !== 200) return saved;
  return draftAction(h, accessToken, "publish", saved.json().revision, projectId);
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
    repeated.templates[0].blocks[1].questions[0].visible_if = {
      q: "price_tags_ok",
      op: "answered",
    };
    const res = await publish(h, tokens.projectAdmin, repeated);
    expect(res.statusCode).toBe(422);
    expect(res.json().issues).toEqual([
      {
        path: "templates.0.blocks.1.questions.0.visible_if.q",
        code: "forward_reference",
        message: expect.any(String),
      },
    ]);
    // ADR-0094 п. 6–7, R-3: the same refusal for an admin in Russian.
    const russian = await h.app.inject({
      method: "POST",
      url: `${draftUrl(IDS.project)}/publish`,
      headers: { authorization: `Bearer ${tokens.projectAdmin}`, "accept-language": "ru" },
      payload: { revision: await revisionOf(h, tokens.projectAdmin, IDS.project) },
    });
    expect(russian.statusCode).toBe(422);
    expect(russian.json()).toMatchObject({
      message: "Документ нельзя опубликовать",
      issues: [
        {
          path: "templates.0.blocks.1.questions.0.visible_if.q",
          code: "forward_reference",
          message:
            '"price_tags_ok" не выше этого условия: условие читает только предыдущие вопросы',
        },
      ],
    });
    delete repeated.templates[0].blocks[1].questions[0].visible_if;
    repeated.templates[0].blocks[1].questions[1].key = "display_ok";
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
    const version = {
      version: 1,
      published_at: "2026-10-15T08:00:00.000Z",
      published_by: USERS.projectAdmin.id,
    };
    // The first version: nothing to compare with. Each refused upload above stayed in the draft
    // (revisions 1–4); this one is revision 5, and the draft became the published document.
    expect(res.json()).toEqual({
      ...version,
      previous_version: null,
      changes: null,
      draft_revision: 6,
      // No plan rules in the project (ADR-0039 п. 3).
      plan_rules_without_template: [],
      // No device signed in to the project (ADR-0044 п. 6).
      outdated_devices: [],
    });
    expect(
      h.sink.lines.find((l) => l.event === "config.published" && l.version === 1),
    ).toMatchObject({ project_id: IDS.project, user_id: USERS.projectAdmin.id });

    const versions = await list(h, tokens.projectAdmin);
    expect(versions.json()).toEqual({ current_version: 1, versions: [version] });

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

  test("simultaneous publications of one revision: one version, the other is a conflict", async () => {
    const revision = await revisionOf(h, tokens.projectAdmin, IDS.project);
    const results = await Promise.all([
      draftAction(h, tokens.projectAdmin, "publish", revision),
      draftAction(h, tokens.platformAdmin, "publish", revision),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    const published = results.find((r) => r.statusCode === 201);
    expect(published?.json().version).toBe(5);
    expect(results.find((r) => r.statusCode === 409)?.json()).toMatchObject({
      code: "draft_conflict",
      draft: { revision: revision + 1 },
    });
    expect((await list(h, tokens.projectAdmin)).json().current_version).toBe(5);
  });
});

describe("S2-8: the draft (ADR-0028) — client B's project, nothing in it yet", () => {
  const read = () => readDraft(h, tokens.adminB, B.project);
  const save = (revision: number, document: unknown, token = tokens.adminB) =>
    saveDraft(h, token, revision, document, B.project);
  const act = (action: "revert" | "publish", revision: number, token = tokens.adminB) =>
    draftAction(h, token, action, revision, B.project);
  const versionsOfB = async () => (await list(h, tokens.adminB, B.project)).json();

  test("nobody saved it, nothing published: empty, revision 0; nothing to revert or publish", async () => {
    const empty = { document: null, revision: 0, saved_at: null, saved_by: null };
    expect((await read()).json()).toEqual(empty);
    const revert = await act("revert", 0);
    expect(revert.statusCode).toBe(409);
    expect(revert.json()).toMatchObject({ code: "nothing_published", draft: empty });
    const publish = await act("publish", 0);
    expect(publish.statusCode).toBe(422);
    expect(publish.json().issues).toEqual([expect.objectContaining({ path: "", code: "schema" })]);
    expect((await versionsOfB()).current_version).toBeNull();
  });

  test("any JSON object is saved; a save on an old revision is a conflict that changes nothing", async () => {
    const first = await save(0, { unfinished: true });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({
      document: { unfinished: true },
      revision: 1,
      saved_at: "2026-10-15T09:00:00.000Z",
      saved_by: B.admin.id,
    });

    // Platform admin saves on top of revision 1; the Project admin still has revision 1 open.
    const other = await save(1, slice1(), tokens.platformAdmin);
    expect(other.json()).toMatchObject({ revision: 2, saved_by: USERS.platformAdmin.id });
    const stale = await save(1, { mine: true });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toEqual({
      statusCode: 409,
      error: "Conflict",
      message: "The draft was saved by someone else: load the current draft",
      code: "draft_conflict",
      draft: {
        document: slice1(),
        revision: 2,
        saved_at: "2026-10-15T09:00:00.000Z",
        saved_by: USERS.platformAdmin.id,
      },
    });
    expect((await act("revert", 1)).json().code).toBe("draft_conflict");
    expect((await act("publish", 1)).json().code).toBe("draft_conflict");
    expect((await read()).json().revision).toBe(2);
    expect((await versionsOfB()).current_version).toBeNull();
  });

  test("publish: the saved draft becomes version 1, the draft becomes its document", async () => {
    const res = await act("publish", 2);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      version: 1,
      previous_version: null,
      changes: null,
      draft_revision: 3,
    });
    const draft = (await read()).json();
    expect(draft.revision).toBe(3);
    expect(draft.document).toEqual((await get(h, tokens.adminB, 1, B.project)).json().document);
  });

  test("S2-8: draft edits stay in the draft; the app still gets version 1; revert restores it", async () => {
    const edited = slice1();
    edited.templates[0].blocks[1].questions.push({
      key: "fridge_ok",
      type: "boolean",
      label: "Fridge ok?",
    });
    expect((await save(3, edited)).json().revision).toBe(4);

    // Back after closing the browser: the edits are there; the published version is not changed.
    expect((await read()).json()).toMatchObject({ document: edited, revision: 4 });
    expect((await versionsOfB()).current_version).toBe(1);

    const reverted = await act("revert", 4);
    expect(reverted.statusCode).toBe(200);
    expect(reverted.json()).toMatchObject({ revision: 5, saved_by: B.admin.id });
    expect(reverted.json().document).toEqual(
      (await get(h, tokens.adminB, 1, B.project)).json().document,
    );
    expect((await versionsOfB()).versions).toHaveLength(1);
  });

  test("S2-7: errors of the draft are listed, no version; fixed — version 2 with the summary", async () => {
    const broken = slice1();
    const [template] = broken.templates;
    const [, checks, promo] = template.blocks;
    // Refers to a question below it.
    checks.questions[0].visible_if = { q: "promo_present", op: "eq", value: true };
    // `price_tags_ok` was boolean in version 1; as text `gt` does not apply to it.
    checks.questions[1] = { key: "price_tags_ok", type: "text", label: "Price tags" };
    promo.questions[1].visible_if = { q: "price_tags_ok", op: "gt", value: "a" };
    // Not an attribute of B's outlets, not a product list of B.
    promo.visible_if = { attr: "segment", op: "eq", value: "A" };
    template.blocks.push({
      key: "availability",
      title: "Availability",
      repeat: { mode: "per_product", product_list: "core" },
      questions: [{ key: "on_shelf", type: "boolean", label: "On shelf?" }],
    });
    const saved = await save(5, broken);
    const res = await act("publish", saved.json().revision);
    expect(res.statusCode).toBe(422);
    const codes = res.json().issues.map((i: { code: string }) => i.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        "forward_reference",
        "key_type_changed",
        "operator_not_allowed",
        "unknown_attribute",
        "unknown_product_list",
      ]),
    );
    expect((await versionsOfB()).current_version).toBe(1);
    expect((await read()).json()).toMatchObject({ document: broken, revision: 6 });

    const fixed = slice1();
    fixed.templates[0].blocks[1].questions.push({
      key: "fridge_ok",
      type: "boolean",
      label: "Fridge ok?",
    });
    fixed.templates[0].blocks[2].title = "Promo stand";
    fixed.templates.splice(1, 1);
    const published = await act("publish", (await save(6, fixed)).json().revision);
    expect(published.statusCode).toBe(201);
    expect(published.json()).toMatchObject({ version: 2, previous_version: 1, draft_revision: 8 });
    expect(published.json().changes).toEqual([
      {
        kind: "question",
        action: "added",
        template: "slice1_visit",
        key: "fridge_ok",
        title: "Fridge ok?",
      },
      {
        kind: "block",
        action: "changed",
        template: "slice1_visit",
        key: "promo",
        title: "Promo stand",
        fields: ["title"],
      },
      {
        kind: "template",
        action: "removed",
        template: "photo_check",
        key: "photo_check",
        title: "Photo check",
      },
    ]);
  });

  test("names of attributes and product lists are checked against the project catalog", async () => {
    const draft = slice1();
    draft.templates[0].blocks[2].visible_if = { attr: "segment", op: "eq", value: "A" };
    draft.templates[0].blocks.push({
      key: "availability",
      title: "Availability",
      repeat: {
        mode: "per_product",
        product_list: "core",
        product_filter: { product_attr: "volume", op: "eq", value: "1l" },
      },
      questions: [{ key: "on_shelf", type: "boolean", label: "On shelf?" }],
    });
    const codesOf = async () => {
      const saved = await save((await read()).json().revision, draft);
      const res = await act("publish", saved.json().revision);
      expect(res.statusCode).toBe(422);
      return res.json().issues.map((i: { code: string }) => i.code);
    };
    const unknown = ["unknown_attribute", "unknown_product_attribute", "unknown_product_list"];
    expect(await codesOf()).toEqual(expect.arrayContaining(unknown));

    for (const sql of [
      "INSERT INTO outlet_attribute (tenant_id, project_id, key, name) VALUES ($1, $2, 'segment', 'Segment')",
      "INSERT INTO product_attribute (tenant_id, project_id, key, name) VALUES ($1, $2, 'volume', 'Volume')",
      "INSERT INTO product_list (tenant_id, project_id, key, name, kind) VALUES ($1, $2, 'core', 'Core', 'static')",
    ]) {
      await query(h.db.ownerUrl, sql, [B.tenant, B.project]);
    }
    // The names are known now: the condition and the per-product block publish (task 2.15).
    const known = await save((await read()).json().revision, draft);
    expect((await act("publish", known.json().revision)).statusCode).toBe(201);
    expect((await versionsOfB()).current_version).toBe(3);

    // A deactivated list is not in the catalog.
    await query(h.db.ownerUrl, "UPDATE product_list SET active = false WHERE project_id = $1", [
      B.project,
    ]);
    expect(await codesOf()).toContain("unknown_product_list");
    expect((await versionsOfB()).current_version).toBe(3);
  });
});

describe("requests", () => {
  test("the document must be a JSON object", async () => {
    expect((await publish(h, tokens.projectAdmin, [slice1()])).statusCode).toBe(400);
    expect((await publish(h, tokens.projectAdmin, "text")).statusCode).toBe(400);
    const noBody = await h.app.inject({
      method: "PUT",
      url: draftUrl(IDS.project),
      headers: { authorization: `Bearer ${tokens.projectAdmin}` },
      payload: {},
    });
    expect(noBody.statusCode).toBe(400);
    expect((await saveDraft(h, tokens.projectAdmin, -1, slice1())).statusCode).toBe(400);
    expect((await draftAction(h, tokens.projectAdmin, "publish", 1.5)).statusCode).toBe(400);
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

  test.each([
    ["observer", 403],
    ["supervisor", 200],
  ] as const)(
    "%s does not read, edit or publish the draft; versions — %i (ADR-0074 п. 1)",
    async (role, versions) => {
      expect((await list(h, tokens[role])).statusCode).toBe(versions);
      expect((await get(h, tokens[role], 1)).statusCode).toBe(versions);
      const res = await publish(h, tokens[role], slice1());
      expect(res.statusCode).toBe(403);
      expect(res.json().message).toBe("Only Platform admin and Project admin edit and publish");
      expect((await readDraft(h, tokens[role])).statusCode).toBe(403);
      expect((await draftAction(h, tokens[role], "revert", 0)).statusCode).toBe(403);
      expect((await draftAction(h, tokens[role], "publish", 0)).statusCode).toBe(403);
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
  test("Project admin of B: client A's versions and draft are 404", async () => {
    expect((await list(h, tokens.adminB, IDS.project)).statusCode).toBe(404);
    expect((await readDraft(h, tokens.adminB, IDS.project)).statusCode).toBe(404);
    expect((await saveDraft(h, tokens.adminB, 0, slice1(), IDS.project)).statusCode).toBe(404);
    expect((await draftAction(h, tokens.adminB, "revert", 0, IDS.project)).statusCode).toBe(404);
    expect((await draftAction(h, tokens.adminB, "publish", 0, IDS.project)).statusCode).toBe(404);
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
      const draft = await readDraft(open, bToken, IDS.project);
      expect(draft.statusCode).toBe(404);
      expect(draft.body).not.toContain("slice1_visit");
      expect((await saveDraft(open, bToken, 2, { b: true }, IDS.project)).statusCode).toBe(404);
      expect((await draftAction(open, bToken, "revert", 2, IDS.project)).statusCode).toBe(404);
      const drafts = await query(
        open.db.ownerUrl,
        "SELECT revision, saved_by FROM config_draft WHERE project_id = $1",
        [IDS.project],
      );
      expect(drafts).toEqual([{ revision: 2, saved_by: USERS.projectAdmin.id }]);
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

describe("the outdated devices of a publication cannot be read (ADR-0044 п. 6)", () => {
  let failing: Harness;
  beforeAll(async () => {
    failing = await harness(undefined, {
      seed: seedB,
      outdatedDevices: () => Promise.reject(new Error("auth pool timed out")),
    });
  });
  afterAll(() => failing.close());

  test("the version is published and answered; the list is null and the failure logged", async () => {
    const res = await publish(failing, await token(failing, USERS.projectAdmin.email), slice1());
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ version: 1, outdated_devices: null });
    expect(
      failing.sink.lines.find((l) => l.event === "config.outdated_devices_failed"),
    ).toMatchObject({ project_id: IDS.project });
    expect(failing.sink.lines.some((l) => l.event === "config.published")).toBe(true);
  });
});
