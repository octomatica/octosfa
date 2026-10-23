// Acceptance of task 4.9 (docs/scenarios/slice-4.md, S4-1 in the admin app): the Project admin
// sets a task on two outlets in one go, each with its outlet's field worker by default; the field
// worker does one of them in a visit sent over the mobile API, as the app sends it; the card of
// the task shows the result — the visit, the comment and the photo — and the card of the visit its
// task. Outlets, their assignment and a config version of «Acme Retail» are written straight into
// the tables (the screens of tasks 1.5 and 1.4 are covered by their own specs). Runs after
// visit-template.spec.ts, which expects «Acme Retail» to have no published version yet; the
// version written here comes after it and uses keys of its own.
import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { openSection } from "./api";
import { API_URL, PASSWORD, USERS } from "./env";

const ADMIN_API = `${API_URL}/api/admin/v1`;
const MOBILE_API = `${API_URL}/api/mobile/v1`;
const TEMPLATE = "e2e_tasks";
const TEXT = "Photograph the new display";

interface Seeded {
  project: string;
  version: number;
  outlets: { first: string; second: string };
}

/** Two outlets of «Acme Retail» assigned to the field worker and a version with one template. */
async function seed(): Promise<Seeded> {
  const client = new pg.Client({ connectionString: process.env.E2E_OWNER_DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query<{ id: string; tenant_id: string }>(
      "SELECT id, tenant_id FROM project WHERE name = 'Acme Retail'",
    );
    const project = rows[0];
    if (!project) throw new Error("no «Acme Retail»");
    const { id, tenant_id: tenant } = project;
    const outlets = { first: randomUUID(), second: randomUUID() };
    for (const [outlet, code, name] of [
      [outlets.first, "TASK-001", "Task shop one"],
      [outlets.second, "TASK-002", "Task shop two"],
    ] as const) {
      await client.query(
        `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
         VALUES ($1, $2, $3, $4, $5, 'Europe/Warsaw')`,
        [outlet, tenant, id, code, name],
      );
      await client.query(
        `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id)
         SELECT $1, $2, u.id, $3 FROM "user" u WHERE u.email = $4`,
        [tenant, id, outlet, USERS.fieldWorker],
      );
    }
    const next = await client.query<{ next: number }>(
      "SELECT coalesce(max(version), 0) + 1 AS next FROM config_version WHERE project_id = $1",
      [id],
    );
    const version = next.rows[0]?.next ?? 1;
    const document = {
      schema_version: 1,
      config_version: version,
      published_at: "2026-10-21T09:00:00Z",
      currency: "PLN",
      templates: [
        {
          key: TEMPLATE,
          title: "Task visit",
          allow_unplanned: true,
          blocks: [
            {
              key: "e2e_tasks_checks",
              title: "Checks",
              required: true,
              repeat: { mode: "single" },
              questions: [
                { key: "e2e_tasks_ok", type: "boolean", label: "Shelf in order?", required: true },
              ],
            },
          ],
        },
      ],
    };
    await client.query(
      `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
       SELECT $1, $2, $3, $4::jsonb, u.id FROM "user" u WHERE u.email = $5`,
      [tenant, id, version, JSON.stringify(document), USERS.projectAdmin],
    );
    return { project: id, version, outlets };
  } finally {
    await client.end();
  }
}

async function call<T>(url: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.token) headers.set("authorization", `Bearer ${init.token}`);
  if (init.body) headers.set("content-type", "application/json");
  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${url}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : (undefined as T);
}

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** The field worker does the task at the first outlet: «done», a comment and a photo. */
async function doTask(seeded: Seeded, taskId: string): Promise<{ visit: string; photo: string }> {
  const mobile = await call<{ access_token: string }>(`${MOBILE_API}/auth/login`, {
    method: "POST",
    body: JSON.stringify({
      email: USERS.fieldWorker,
      password: PASSWORD,
      device: {
        device_id: "e2e-tasks-device",
        model: "Pixel 8",
        os_version: "Android 15",
        app_version: "0.1.0",
      },
    }),
  });
  const visit = randomUUID();
  const photo = randomUUID();
  // Started a minute ago: before the end of the due date, so the result closes the task.
  const started = new Date(Date.now() - 60_000);
  await call(`${MOBILE_API}/projects/${seeded.project}/visits/${visit}`, {
    method: "PUT",
    token: mobile.access_token,
    headers: { "x-device-time": new Date().toISOString() },
    body: JSON.stringify({
      outlet_id: seeded.outlets.first,
      config_version: seeded.version,
      template_key: TEMPLATE,
      revision: 1,
      started_at: started.toISOString(),
      finished_at: new Date(started.getTime() + 30_000).toISOString(),
      answers: [{ key: "e2e_tasks_ok", value: true }],
      photos: [
        {
          id: photo,
          task_id: taskId,
          taken_at: new Date(started.getTime() + 10_000).toISOString(),
          source: "camera",
        },
      ],
      task_results: [{ task_id: taskId, done: true, comment: "New display is up" }],
    }),
  });
  return { visit, photo };
}

test("S4-1: a task on two outlets; the result of a done one in its card and its visit", async ({
  page,
}) => {
  const seeded = await seed();
  await signIn(page, USERS.projectAdmin);

  await openSection(page, "Acme Retail", "Tasks");
  await expect(page.getByRole("heading", { name: "Tasks: Acme Retail" })).toBeVisible();
  await page.getByRole("link", { name: "New task" }).click();

  await page.getByRole("searchbox", { name: "Search outlets" }).fill("Task shop");
  const found = page.getByRole("list", { name: "Found outlets" });
  // The search waits for a pause in typing: wait until it shows only the two shops.
  await expect(found.getByRole("button")).toHaveCount(2);
  await found.getByRole("button", { name: "Add TASK-001 · Task shop one" }).click();
  await found.getByRole("button", { name: "Add TASK-002 · Task shop two" }).click();
  // Each outlet gets its field worker by default (ADR-0057 п. 2).
  const chosen = page.getByRole("list", { name: "Outlets of the task" });
  for (const code of ["TASK-001 · Task shop one", "TASK-002 · Task shop two"]) {
    await expect(chosen.getByLabel(`Assignee at ${code}`)).toHaveText(/./);
    await expect(chosen.getByLabel(`Assignee at ${code}`)).not.toHaveValue("");
  }
  await page.getByLabel("Task", { exact: true }).fill(TEXT);
  await page.getByLabel(/Photo required/).check();
  await page.getByRole("button", { name: "Set 2 tasks" }).click();

  const tasks = page.getByRole("region", { name: "Tasks" });
  await expect(tasks.getByRole("row").filter({ hasText: "TASK-00" })).toHaveCount(2);
  await expect(tasks.getByRole("row").filter({ hasText: "TASK-001" })).toContainText(
    "Open · photo",
  );

  // The field worker sends the visit with the result, as the app does.
  const admin = await call<{ access_token: string }>(`${ADMIN_API}/auth/login`, {
    method: "POST",
    body: JSON.stringify({ email: USERS.projectAdmin, password: PASSWORD }),
  });
  const list = await call<{ tasks: { id: string; outlet: { id: string } }[] }>(
    `${ADMIN_API}/projects/${seeded.project}/tasks?outlet_id=${seeded.outlets.first}`,
    { token: admin.access_token },
  );
  const taskId = list.tasks[0]?.id ?? "";
  const done = await doTask(seeded, taskId);

  await page.reload();
  const row = tasks.getByRole("row").filter({ hasText: "TASK-001" });
  await expect(row).toContainText("Done");
  await expect(tasks.getByRole("row").filter({ hasText: "TASK-002" })).toContainText("Open");
  await row.getByRole("link", { name: TEXT }).click();

  await expect(page.getByRole("heading", { name: "Task: TASK-001 · Task shop one" })).toBeVisible();
  await expect(page.getByLabel("Task details")).toContainText("Done");
  const result = page.getByRole("list", { name: "Results" }).getByRole("listitem");
  await expect(result).toHaveCount(1);
  await expect(result).toContainText("New display is up");
  await expect(result).toContainText("closed the task");
  await expect(result.getByRole("figure")).toContainText("Waiting for upload");
  // Edit and cancel are gone: a done task stays as it is.
  await expect(page.getByRole("button", { name: "Edit" })).toHaveCount(0);

  await result.getByRole("link", { name: "Open visit" }).click();
  await expect(page).toHaveURL(new RegExp(`/visits/${done.visit}$`));
  const visitTasks = page.getByRole("list", { name: "Task results" });
  await expect(visitTasks).toContainText(TEXT);
  await expect(visitTasks).toContainText("New display is up");
  await expect(visitTasks.getByRole("figure", { name: `Task photo 1 ${TEXT}` })).toBeVisible();
});
