// ADR-0003: uniqueness of names and defaults of a new project.
import { describe, expect, test } from "vitest";
import { A, B, migratedDatabase, ownerQuery, rejectionCode } from "../test/db.ts";

const db = await migratedDatabase();
const q = (text: string, params: unknown[] = []) => ownerQuery(db.ownerUrl, text, params);

describe("tenant", () => {
  test("name is unique across the system, ignoring case", async () => {
    expect(await rejectionCode(q(`INSERT INTO tenant (name) VALUES ('Gate tenant A')`))).toBe(
      "23505",
    );
    expect(await rejectionCode(q(`INSERT INTO tenant (name) VALUES ('GATE TENANT a')`))).toBe(
      "23505",
    );
  });

  test("status is active by default and limited to active / archived", async () => {
    const [t] = await q(`INSERT INTO tenant (name) VALUES ('Defaults') RETURNING status`);
    expect(t?.status).toBe("active");
    expect(await rejectionCode(q(`INSERT INTO tenant (name, status) VALUES ('S', 'paused')`))).toBe(
      "22P02",
    );
  });
});

describe("project", () => {
  test("name is unique within a tenant ignoring case, not across tenants", async () => {
    const insert = (tenantId: string, name: string) =>
      q(`INSERT INTO project (tenant_id, name, timezone) VALUES ($1, $2, 'UTC')`, [tenantId, name]);
    expect(await rejectionCode(insert(A.tenant, "Gate project"))).toBe("23505");
    expect(await rejectionCode(insert(A.tenant, "GATE PROJECT"))).toBe("23505");
    await insert(A.tenant, "Only in A");
    await insert(B.tenant, "Only in A");
  });

  test("timezone is required; defaults: draft, en, 12 months, no config version, flag off", async () => {
    expect(
      await rejectionCode(
        q(`INSERT INTO project (tenant_id, name) VALUES ($1, 'No tz')`, [A.tenant]),
      ),
    ).toBe("23502");
    const [p] = await q(
      `INSERT INTO project (tenant_id, name, timezone) VALUES ($1, 'Defaults', 'Europe/Warsaw')
       RETURNING status, language, photo_retention_months, current_config_version_id,
                 mark_rest_on_shelf`,
      [A.tenant],
    );
    expect(p).toEqual({
      status: "draft",
      language: "en",
      photo_retention_months: 12,
      current_config_version_id: null,
      mark_rest_on_shelf: false,
    });
  });

  test("photo retention must be positive", async () => {
    const insert = q(
      `INSERT INTO project (tenant_id, name, timezone, photo_retention_months)
       VALUES ($1, 'Zero', 'UTC', 0)`,
      [A.tenant],
    );
    expect(await rejectionCode(insert)).toBe("23514");
  });
});

describe("user and project_membership", () => {
  test("email is unique case-insensitively", async () => {
    const insert = q(`INSERT INTO "user" (email, name) VALUES ('MEMBER.A@example.test', 'Dup')`);
    expect(await rejectionCode(insert)).toBe("23505");
  });

  test("one membership per user and project", async () => {
    const insert = q(
      `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
       VALUES ($1, $2, $3, 'observer')`,
      [A.tenant, A.project, A.user],
    );
    expect(await rejectionCode(insert)).toBe("23505");
  });

  test("membership cannot pair a project with another tenant", async () => {
    const insert = q(
      `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
       VALUES ($1, $2, $3, 'observer')`,
      [A.tenant, B.project, A.user],
    );
    expect(await rejectionCode(insert)).toBe("23503");
  });
});
