// S0-T1 users in an existing project (ADR-0004, task 0.13): the operator command that adds a user
// to a project. Accounts through sfa_platform, memberships through sfa_app with the tenant context.
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DEVICE, type Harness, harness, IDS, USERS } from "../../../test/auth-fixture.ts";
import { martEvents, query } from "../../../test/db.ts";
import { testSecret } from "../../../test/secrets.ts";
import { SURFACES } from "../../app.ts";
import { projectMembers } from "../projects/index.ts";
import {
  type CommandIO,
  membershipConflict,
  parseAddMemberArgs,
  runAddProjectMember,
} from "./commands.ts";

/** Second client with its own project: the RFC-0 rule holds across tenants. */
const OTHER = {
  tenant: "0b000000-0000-4000-8000-000000000001",
  project: "0b000000-0000-4000-8000-000000000002",
};
const MISSING_PROJECT = "0b000000-0000-4000-8000-0000000000ff";

const args = (email: string, role: string, project: string, name = "Anna Field") => [
  "--email",
  email,
  "--name",
  name,
  "--role",
  role,
  "--project",
  project,
];

describe("arguments", () => {
  test("all four options, trimmed", () => {
    expect(
      parseAddMemberArgs(args(" anna@example.test ", "field_worker", ` ${IDS.project} `, " Anna ")),
    ).toEqual({
      ok: true,
      value: {
        email: "anna@example.test",
        name: "Anna",
        role: "field_worker",
        project: { id: IDS.project },
      },
    });
    expect(
      parseAddMemberArgs([
        ...args("a@example.test", "observer", " Demo Merch "),
        "--tenant",
        " Demo ",
      ]),
    ).toMatchObject({ ok: true, value: { project: { tenant: "Demo", name: "Demo Merch" } } });
    expect(
      parseAddMemberArgs([
        `--email=a@example.test`,
        "--name=A",
        "--role=observer",
        `--project=${IDS.project}`,
      ]).ok,
    ).toBe(true);
  });

  test("missing, empty, unknown and positional arguments print the usage only", () => {
    const secret = testSecret("misplaced");
    for (const bad of [
      [],
      args("a@example.test", "observer", IDS.project).slice(0, 6),
      args("a@example.test", "observer", IDS.project, "  "),
      [...args("a@example.test", "observer", IDS.project), "--password", secret],
      [...args("a@example.test", "observer", IDS.project), secret],
      ["--email"],
      [...args("a@example.test", "observer", "Demo Merch"), "--tenant", " "],
    ]) {
      const result = parseAddMemberArgs(bad);
      expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/^usage: /) });
      expect(JSON.stringify(result)).not.toContain(secret);
    }
  });

  test("invalid email, role and project id", () => {
    expect(parseAddMemberArgs(args("not-an-email", "observer", IDS.project))).toEqual({
      ok: false,
      error: "error: --email is not an email address",
    });
    expect(parseAddMemberArgs(args("a@example.test", "platform_admin", IDS.project))).toEqual({
      ok: false,
      error: "error: Platform admin is not a project role; use auth:create-platform-admin",
    });
    expect(parseAddMemberArgs(args("a@example.test", "owner", IDS.project))).toEqual({
      ok: false,
      error: "error: --role must be one of: project_admin, observer, supervisor, field_worker",
    });
    expect(parseAddMemberArgs(args("a@example.test", "observer", "Demo Merch"))).toEqual({
      ok: false,
      error: "error: --project is not a project id; give --tenant with a name",
    });
  });
});

describe("RFC-0: a field worker or supervisor is a member of exactly one project", () => {
  const A = "p-a";
  const B = "p-b";
  test.each([
    // existing memberships, project, role, refused?
    [[], A, "field_worker", false],
    [[{ projectId: A, role: "field_worker" }], A, "field_worker", false],
    [[{ projectId: A, role: "observer" }], A, "project_admin", true],
    [[{ projectId: A, role: "project_admin" }], B, "observer", false],
    [[{ projectId: A, role: "project_admin" }], B, "field_worker", true],
    [[{ projectId: A, role: "observer" }], B, "supervisor", true],
    [[{ projectId: A, role: "supervisor" }], B, "project_admin", true],
    [[{ projectId: A, role: "field_worker" }], B, "observer", true],
  ] as const)("%j + %s as %s → refused: %s", (existing, project, role, refused) => {
    expect(membershipConflict(existing, project, role) !== undefined).toBe(refused);
  });
});

describe("S0-T1 operator command", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness(undefined, {
      seed: async (db) => {
        await query(db.ownerUrl, "INSERT INTO tenant (id, name) VALUES ($1, 'Other client')", [
          OTHER.tenant,
        ]);
        await query(
          db.ownerUrl,
          `INSERT INTO project (id, tenant_id, name, timezone) VALUES ($2, $1, 'Other Merch', 'Europe/Berlin')`,
          [OTHER.tenant, OTHER.project],
        );
      },
    });
  });
  afterAll(() => h.close());

  function io(env: Record<string, string>, stdin?: string) {
    const out: string[] = [];
    const value: CommandIO = {
      env: { DATABASE_URL_PLATFORM: h.db.platformUrl, DATABASE_URL_APP: h.db.appUrl, ...env },
      print: (line) => out.push(line),
      ...(stdin === undefined ? {} : { readStdin: async () => stdin }),
    };
    return { io: value, out };
  }

  const memberships = (email: string) =>
    query(
      h.db.ownerUrl,
      `SELECT m.tenant_id, m.project_id, m.role FROM project_membership m
       JOIN "user" u ON u.id = m.user_id WHERE lower(u.email) = lower($1) ORDER BY m.project_id`,
      [email],
    );
  const userCount = async (email: string) =>
    (
      await query(
        h.db.ownerUrl,
        `SELECT count(*)::int AS n FROM "user" WHERE lower(email) = lower($1)`,
        [email],
      )
    )[0]?.n;

  const mobileLogin = (email: string, password: string) =>
    h.app.inject({
      method: "POST",
      url: `${SURFACES.mobile.prefix}/auth/login`,
      payload: { email, password, device: DEVICE },
    });
  const adminLogin = (email: string, password: string) =>
    h.app.inject({
      method: "POST",
      url: `${SURFACES.admin.prefix}/auth/login`,
      payload: { email, password },
    });

  test("a new field worker is created, signs in to mobile with the project; a re-run changes nothing", async () => {
    const email = "demo.merch@example.test";
    const secret = testSecret("field");
    const first = io({ NEW_PASSWORD: secret });
    expect(
      await runAddProjectMember(args(email, "field_worker", IDS.project), first.io, projectMembers),
    ).toBe(0);
    expect(first.out).toEqual([
      `created user ${email}`,
      `added ${email} to project "Demo Merch" as field_worker`,
    ]);
    expect(await memberships(email)).toEqual([
      { tenant_id: IDS.tenant, project_id: IDS.project, role: "field_worker" },
    ]);

    const login = await mobileLogin(email, secret);
    expect(login.statusCode).toBe(200);
    expect(login.json()).toMatchObject({
      user: { email, name: "Anna Field" },
      project: { id: IDS.project, name: "Demo Merch" },
    });

    // Same parameters, another password and email case: no duplicate, the password is kept.
    const other = testSecret("other");
    const second = io({ NEW_PASSWORD: other });
    expect(
      await runAddProjectMember(
        args(email.toUpperCase(), "field_worker", IDS.project),
        second.io,
        projectMembers,
      ),
    ).toBe(0);
    expect(second.out).toEqual([
      `${email.toUpperCase()} is already field_worker of project "Demo Merch", nothing changed`,
    ]);
    expect(await userCount(email)).toBe(1);
    expect(await memberships(email)).toHaveLength(1);
    // ADR-0062 п. 8: the new member reaches `dim_user`; the re-run writes nothing.
    const [account] = await query<{ id: string }>(
      h.db.ownerUrl,
      `SELECT id FROM "user" WHERE email = $1`,
      [email],
    );
    expect(await martEvents(h.db.ownerUrl, { mentions: account?.id ?? "none" })).toEqual([
      { kind: "member_changed", project_id: IDS.project, payload: { user_ids: [account?.id] } },
    ]);
    expect((await mobileLogin(email, other)).statusCode).toBe(401);
    expect((await mobileLogin(email, secret)).statusCode).toBe(200);

    const everything = [...first.out, ...second.out, h.sink.text].join("\n");
    expect(everything).not.toContain(secret);
    expect(everything).not.toContain(other);
  });

  test("a Project admin of another client from stdin; a Project admin may be in several projects", async () => {
    const email = "pa.b@example.test";
    const secret = testSecret("pa");
    const first = io({}, `${secret}\n`);
    expect(
      await runAddProjectMember(
        args(email, "project_admin", OTHER.project, "B Admin"),
        first.io,
        projectMembers,
      ),
    ).toBe(0);
    expect(first.out.at(-1)).toBe(`added ${email} to project "Other Merch" as project_admin`);
    expect((await adminLogin(email, secret)).statusCode).toBe(200);
    expect((await mobileLogin(email, secret)).statusCode).toBe(403);

    // The existing account keeps its name; no password is needed for it. Project by names.
    const second = io({});
    const byName = [...args(email, "observer", "demo MERCH", "Other Name"), "--tenant", "DEMO"];
    expect(await runAddProjectMember(byName, second.io, projectMembers)).toBe(0);
    expect(second.out).toEqual([
      `user ${email} exists as "B Admin", name and password not changed`,
      `added ${email} to project "Demo Merch" as observer`,
    ]);
    expect(await memberships(email)).toEqual([
      { tenant_id: IDS.tenant, project_id: IDS.project, role: "observer" },
      { tenant_id: OTHER.tenant, project_id: OTHER.project, role: "project_admin" },
    ]);
    expect([...first.out, ...second.out].join("\n")).not.toContain(secret);
  });

  test.each([
    [
      "field worker to a second project of the same client",
      USERS.fieldWorker.email,
      "field_worker",
      IDS.otherProject,
    ],
    [
      "supervisor to a project of another client",
      USERS.supervisor.email,
      "supervisor",
      OTHER.project,
    ],
    ["field worker as observer elsewhere", USERS.fieldWorker.email, "observer", OTHER.project],
    [
      "Project admin as field worker of a second project",
      USERS.projectAdmin.email,
      "field_worker",
      IDS.otherProject,
    ],
    ["another role in the same project", USERS.observer.email, "project_admin", IDS.project],
  ])("refused: %s", async (_case, email, role, project) => {
    const before = await memberships(email);
    const run = io({ NEW_PASSWORD: testSecret("unused") });
    expect(await runAddProjectMember(args(email, role, project), run.io, projectMembers)).toBe(1);
    expect(run.out).toHaveLength(1);
    expect(run.out[0]).toMatch(new RegExp(`^error: user ${email} .*; nothing changed$`));
    expect(await memberships(email)).toEqual(before);
  });

  test("Platform admin role, unknown project, new user without password, missing variables", async () => {
    const platform = io({});
    expect(
      await runAddProjectMember(
        args("x@example.test", "platform_admin", IDS.project),
        platform.io,
        projectMembers,
      ),
    ).toBe(1);
    expect(platform.out).toEqual([
      "error: Platform admin is not a project role; use auth:create-platform-admin",
    ]);

    const missing = io({ NEW_PASSWORD: testSecret("x") });
    expect(
      await runAddProjectMember(
        args("x@example.test", "observer", MISSING_PROJECT),
        missing.io,
        projectMembers,
      ),
    ).toBe(1);
    expect(missing.out).toEqual([`error: no project ${MISSING_PROJECT}`]);
    // Names of another client's project under the wrong client.
    const wrongClient = io({ NEW_PASSWORD: testSecret("x") });
    const wrong = [...args("x@example.test", "observer", "Other Merch"), "--tenant", "Demo"];
    expect(await runAddProjectMember(wrong, wrongClient.io, projectMembers)).toBe(1);
    expect(wrongClient.out).toEqual(['error: no project "Other Merch" of client "Demo"']);

    const noPassword = io({}, "\n");
    expect(
      await runAddProjectMember(
        args("x@example.test", "observer", IDS.project),
        noPassword.io,
        projectMembers,
      ),
    ).toBe(1);
    expect(noPassword.out).toEqual([
      "error: no user x@example.test yet and no password: set NEW_PASSWORD or pass it on stdin",
    ]);
    expect(await userCount("x@example.test")).toBe(0);

    // ADR-0051 п. 3: a new user's password has at least 10 characters.
    const short = io({ NEW_PASSWORD: "123456789" });
    expect(
      await runAddProjectMember(
        args("x@example.test", "observer", IDS.project),
        short.io,
        projectMembers,
      ),
    ).toBe(1);
    expect(short.out).toEqual([
      "error: the password must be at least 10 characters, nothing changed",
    ]);
    expect(await userCount("x@example.test")).toBe(0);

    const noEnv = io({ DATABASE_URL_APP: "", DATABASE_URL_PLATFORM: "" });
    expect(
      await runAddProjectMember(
        args("x@example.test", "observer", IDS.project),
        noEnv.io,
        projectMembers,
      ),
    ).toBe(1);
    expect(noEnv.out).toEqual(["error: not set: DATABASE_URL_PLATFORM, DATABASE_URL_APP"]);
  });

  test("the script reads the password from stdin and never prints it", async () => {
    const script = fileURLToPath(
      new URL("../../../scripts/add-project-member.ts", import.meta.url),
    );
    const email = "sup.b@example.test";
    const secret = testSecret("piped");
    const output = await new Promise<string>((resolve, reject) => {
      const child = execFile(
        process.execPath,
        [script, ...args(email, "supervisor", OTHER.project, "B Supervisor")],
        {
          env: {
            PATH: process.env.PATH,
            DATABASE_URL_PLATFORM: h.db.platformUrl,
            DATABASE_URL_APP: h.db.appUrl,
          },
        },
        (err, stdout, stderr) => (err ? reject(err) : resolve(stdout + stderr)),
      );
      child.stdin?.end(`${secret}\n`);
    });
    expect(output).toContain(`added ${email} to project "Other Merch" as supervisor`);
    expect(output).not.toContain(secret);
    const login = await mobileLogin(email, secret);
    expect(login.statusCode).toBe(200);
    expect(login.json().project).toEqual({ id: OTHER.project, name: "Other Merch" });
    expect((await adminLogin(email, secret)).statusCode).toBe(200);
    expect(h.sink.text).not.toContain(secret);
  });
});
