// Tasks of a project (task 4.9, В2, В3, ADR-0057) on a fake API: the list with its filters, the
// form of new tasks, the card with the result, change and cancellation, the tasks of a visit.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { App } from "@/app";
import type { Api } from "@/lib/api";
import { localDate } from "@/lib/plan";
import type { SessionUser } from "@/lib/session";
import type { AdminTask, AdminTaskCard, TaskTargetOutlet } from "@/lib/tasks";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  projectAdmin,
  refused,
  sessionBody,
  user,
} from "@/testing/fake-api";

const API = "/api/admin/v1";
const P = `${API}/projects/${IDS.project}`;
const PROJECT = {
  id: IDS.project,
  tenant_id: IDS.tenant,
  name: "Demo Merch",
  status: "active",
  timezone: "Europe/Warsaw",
  language: "en",
  photo_retention_months: 12,
  created_at: "2026-10-15T08:00:00.000Z",
};
const ANNA = { id: "0c000000-0000-4000-8000-000000000005", name: "Anna Field" };
const BOB = { id: "0c000000-0000-4000-8000-000000000006", name: "Bob Field" };
const SUP = { id: "0c000000-0000-4000-8000-000000000004", name: "Sam Super" };
const ASSIGNEES = [
  { ...ANNA, role: "field_worker" },
  { ...BOB, role: "field_worker" },
  { ...SUP, role: "supervisor" },
];
const VISIT_ID = "0e000000-0000-4000-8000-000000000001";
const PHOTO_URL = "https://photos.example.test/t/1.jpg?X-Amz-Signature=abc";

const targetOutlet = (n: number, assignees: string[] = []): TaskTargetOutlet => ({
  id: `0d000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  external_code: `SHOP-${n}`,
  name: `Shop ${n}`,
  address: "Main st 1",
  city: "Warsaw",
  assignee_ids: assignees,
});

const task = (n: number, overrides: Partial<AdminTask> = {}): AdminTask => ({
  id: `1a000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  outlet: {
    id: targetOutlet(n).id,
    external_code: `SHOP-${n}`,
    name: `Shop ${n}`,
    address: "Main st 1",
    city: "Warsaw",
  },
  assignee: ANNA,
  author: SUP,
  due_date: "2026-10-21",
  description: `Task ${n}`,
  photo_required: false,
  status: "open",
  done_at: null,
  done_visit_id: null,
  cancelled_at: null,
  has_example_photo: false,
  created_at: "2026-10-20T08:00:00.000Z",
  ...overrides,
});

const card = (overrides: Partial<AdminTaskCard> = {}): AdminTaskCard => ({
  ...task(1),
  example_photo_url: null,
  example_photo_deleted_at: null,
  results: [],
  can_change: true,
  ...overrides,
});

function server() {
  return new FakeServer()
    .on(`GET ${P}`, () => json(200, PROJECT))
    .on(`GET ${P}/task-assignees`, () => json(200, ASSIGNEES))
    .on(`GET ${P}/task-outlets`, (r) => {
      const url = new URL(r.url);
      const all = [targetOutlet(1, [ANNA.id]), targetOutlet(2, [BOB.id]), targetOutlet(3)];
      const id = url.searchParams.get("outlet_id");
      const search = url.searchParams.get("search")?.toLowerCase();
      return json(
        200,
        all.filter(
          (o) => (!id || o.id === id) && (!search || o.name.toLowerCase().includes(search)),
        ),
      );
    });
}

async function open(fake: FakeServer, path: string, who: SessionUser = projectAdmin()) {
  const body = sessionBody(who);
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api: Api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({ initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

const requestsOf = (fake: FakeServer, route: string) =>
  fake.requests.filter((r) => `${r.method} ${new URL(r.url).pathname}` === route);

describe("tasks page", () => {
  test("rows with status, assignee and author; filters go to the API", async () => {
    const fake = server().on(`GET ${P}/tasks`, () =>
      json(200, {
        tasks: [
          task(1, { status: "expired", photo_required: true }),
          task(2, { status: "done", assignee: BOB, author: { id: SUP.id, name: null } }),
        ],
        next_cursor: "c1",
      }),
    );
    await open(fake, `/projects/${IDS.project}/tasks`);
    const table = await screen.findByRole("region", { name: "Tasks" });
    const [, first, second] = within(table).getAllByRole("row");
    expect(first?.textContent).toContain("21 Oct 2026");
    expect(first?.textContent).toContain("SHOP-1 · Shop 1");
    expect(first?.textContent).toContain("Overdue · photo");
    expect(first?.textContent).toContain("Sam Super");
    expect(second?.textContent).toContain("Bob Field");
    expect(second?.textContent).toContain("Done");
    expect(second?.textContent).toContain("Not a project member");
    // The status has its icon (ADR-0099): overdue — the alert, done — the check.
    expect(first?.querySelector("svg.lucide-circle-alert")).not.toBeNull();
    expect(second?.querySelector("svg.lucide-circle-check")).not.toBeNull();
    expect(within(table).getByRole("link", { name: "Task 1" }).getAttribute("href")).toBe(
      `/projects/${IDS.project}/tasks/${task(1).id}`,
    );
    expect(screen.getByText("2 tasks shown")).toBeTruthy();

    const u = userEvent.setup();
    await u.selectOptions(screen.getByLabelText("Status"), "expired");
    await u.selectOptions(screen.getByLabelText("Assignee"), BOB.id);
    await u.type(screen.getByLabelText("Due from"), "2026-10-20");
    await waitFor(() => {
      const last = requestsOf(fake, `GET ${P}/tasks`).at(-1);
      const q = new URL(last?.url ?? "").searchParams;
      expect(q.get("status")).toBe("expired");
      expect(q.get("assignee_id")).toBe(BOB.id);
      expect(q.get("due_from")).toBe("2026-10-20");
    });
    await u.click(screen.getByRole("button", { name: "Load more" }));
    await waitFor(() =>
      expect(
        new URL(requestsOf(fake, `GET ${P}/tasks`).at(-1)?.url ?? "").searchParams.get("cursor"),
      ).toBe("c1"),
    );
  });

  test("no tasks yet; the link to a new task", async () => {
    const fake = server().on(`GET ${P}/tasks`, () => json(200, { tasks: [], next_cursor: null }));
    await open(fake, `/projects/${IDS.project}/tasks`);
    expect(await screen.findByText("No tasks yet.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "New task" }).getAttribute("href")).toBe(
      `/projects/${IDS.project}/tasks/new`,
    );
    // The outlet filter has read the outlets already: the new form still starts without any.
    await screen.findByRole("option", { name: "SHOP-1 · Shop 1" });
    await userEvent.click(screen.getByRole("link", { name: "New task" }));
    expect(await screen.findByRole("list", { name: "Found outlets" })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Outlets of the task" })).toBeNull();
  });
});

describe("new task", () => {
  test("two outlets with default assignees: one request, one item per outlet", async () => {
    let body: unknown;
    const fake = server().on(`POST ${P}/tasks`, async (r) => {
      body = await r.json();
      return json(201, { tasks: [task(1), task(2)] });
    });
    fake.on(`GET ${P}/tasks`, () => json(200, { tasks: [task(1), task(2)], next_cursor: null }));
    const history = await open(fake, `/projects/${IDS.project}/tasks/new`);
    const u = userEvent.setup();
    const found = await screen.findByRole("list", { name: "Found outlets" });
    await u.click(within(found).getByRole("button", { name: "Add SHOP-1 · Shop 1" }));
    await u.click(within(found).getByRole("button", { name: "Add SHOP-2 · Shop 2" }));
    // The added outlets leave the search results.
    expect(
      within(screen.getByRole("list", { name: "Found outlets" })).queryByRole("button", {
        name: "Add SHOP-1 · Shop 1",
      }),
    ).toBeNull();
    const chosen = screen.getByRole("list", { name: "Outlets of the task" });
    expect(
      (within(chosen).getByLabelText("Assignee at SHOP-1 · Shop 1") as HTMLSelectElement).value,
    ).toBe(ANNA.id);
    expect(
      (within(chosen).getByLabelText("Assignee at SHOP-2 · Shop 2") as HTMLSelectElement).value,
    ).toBe(BOB.id);
    await u.selectOptions(within(chosen).getByLabelText("Assignee at SHOP-2 · Shop 2"), SUP.id);
    const due = screen.getByLabelText("Due date") as HTMLInputElement;
    const today = localDate(new Date(), "Europe/Warsaw");
    expect(due.value).toBe(today);
    await u.type(screen.getByLabelText("Task"), "Photograph the new display");
    await u.click(screen.getByLabelText(/Photo required/));
    await u.click(screen.getByRole("button", { name: "Set 2 tasks" }));
    await waitFor(() => expect(history.location.pathname).toBe(`/projects/${IDS.project}/tasks`));
    expect(body).toEqual({
      items: [
        { outlet_id: targetOutlet(1).id, assignee_id: ANNA.id },
        { outlet_id: targetOutlet(2).id, assignee_id: SUP.id },
      ],
      due_date: today,
      description: "Photograph the new display",
      photo_required: true,
      example_photo: null,
    });
  });

  test("the default assignee comes from a fresh answer, not the cache of an earlier visit", async () => {
    let assignees = [ANNA.id];
    const fake = server().on(`GET ${P}/task-outlets`, () =>
      json(200, [targetOutlet(1, assignees)]),
    );
    fake.on(`GET ${P}/tasks`, () => json(200, { tasks: [], next_cursor: null }));
    const path = `/projects/${IDS.project}/tasks/new?outlet=${targetOutlet(1).id}`;
    const history = await open(fake, path);
    const label = "Assignee at SHOP-1 · Shop 1";
    expect(((await screen.findByLabelText(label)) as HTMLSelectElement).value).toBe(ANNA.id);
    act(() => history.push(`/projects/${IDS.project}/tasks`));
    await screen.findByText("No tasks yet.");
    // The outlet is assigned to Bob meanwhile: the form asks again and takes him.
    assignees = [BOB.id];
    act(() => history.push(path));
    await waitFor(async () =>
      expect(((await screen.findByLabelText(label)) as HTMLSelectElement).value).toBe(BOB.id),
    );
  });

  test("checks before sending; a refused item shows at its outlet", async () => {
    const fake = server().on(`POST ${P}/tasks`, () =>
      refused(400, "body/items/0/assignee_id must be an active field worker or supervisor"),
    );
    await open(fake, `/projects/${IDS.project}/tasks/new`);
    const u = userEvent.setup();
    await screen.findByRole("list", { name: "Found outlets" });
    await u.click(screen.getByRole("button", { name: "Set task" }));
    expect(screen.getByText("Add at least one outlet")).toBeTruthy();
    expect(screen.getByText("Describe the task")).toBeTruthy();
    expect(requestsOf(fake, `POST ${P}/tasks`)).toHaveLength(0);

    // SHOP-3 has no assignee: the admin must choose.
    await u.click(screen.getByRole("button", { name: "Add SHOP-3 · Shop 3" }));
    await u.type(screen.getByLabelText("Task"), "Check prices");
    await u.click(screen.getByRole("button", { name: "Set task" }));
    expect(screen.getByText("Choose who does the task")).toBeTruthy();
    await u.selectOptions(screen.getByLabelText("Assignee at SHOP-3 · Shop 3"), ANNA.id);
    await u.click(screen.getByRole("button", { name: "Set task" }));
    expect(await screen.findByText("Not an active field worker or supervisor")).toBeTruthy();
  });

  test("an example photo goes as base64; one task opens its card", async () => {
    let body: { example_photo?: { content_base64: string } } = {};
    const fake = server()
      .on(`POST ${P}/tasks`, async (r) => {
        body = await r.json();
        return json(201, { tasks: [task(1)] });
      })
      .on(`GET ${P}/tasks/${task(1).id}`, () => json(200, card()));
    const history = await open(
      fake,
      `/projects/${IDS.project}/tasks/new?outlet=${targetOutlet(1).id}`,
    );
    const u = userEvent.setup();
    // The outlet of the card is in the form already.
    const chosen = await screen.findByRole("list", { name: "Outlets of the task" });
    expect(within(chosen).getByText("SHOP-1 · Shop 1")).toBeTruthy();
    await u.type(screen.getByLabelText("Task"), "Photograph the new display");
    URL.createObjectURL = () => "blob:example";
    URL.revokeObjectURL = () => {};
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "ex.jpg", {
      type: "image/jpeg",
    });
    await u.upload(screen.getByLabelText("Example photo (optional)"), file);
    expect(screen.getByRole("img", { name: "Chosen example" })).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Set task" }));
    await waitFor(() =>
      expect(history.location.pathname).toBe(`/projects/${IDS.project}/tasks/${task(1).id}`),
    );
    expect(body.example_photo).toEqual({ content_base64: "/9j/4A==" });
  });
});

describe("task card", () => {
  const supervisor = () =>
    user({ memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "supervisor" }] });

  test("a done task: the visit, the comment, the photos of each result", async () => {
    const fake = server().on(`GET ${P}/tasks/${task(1).id}`, () =>
      json(
        200,
        card({
          status: "done",
          photo_required: true,
          done_at: "2026-10-21T09:30:00.000Z",
          done_visit_id: VISIT_ID,
          has_example_photo: true,
          example_photo_url: "https://photos.example.test/example.jpg",
          results: [
            {
              visit_id: VISIT_ID,
              local_date: "2026-10-21",
              started_at: "2026-10-21T09:00:00.000Z",
              received_at: "2026-10-21T09:30:00.000Z",
              author: ANNA,
              done: true,
              comment: "New display is up",
              photos: [
                {
                  id: "0f000000-0000-4000-8000-000000000001",
                  taken_at: "2026-10-21T09:10:00.000Z",
                  source: "camera",
                  location: null,
                  status: "uploaded",
                  uploaded_at: "2026-10-21T09:31:00.000Z",
                  size_bytes: 1000,
                  url: PHOTO_URL,
                  url_expires_at: "2026-10-21T09:46:00.000Z",
                  deleted_at: null,
                },
                {
                  id: "0f000000-0000-4000-8000-000000000002",
                  taken_at: "2026-10-21T09:11:00.000Z",
                  source: "camera",
                  location: null,
                  status: "pending",
                  uploaded_at: null,
                  size_bytes: null,
                  url: null,
                  url_expires_at: null,
                  deleted_at: null,
                },
              ],
            },
            {
              visit_id: "0e000000-0000-4000-8000-000000000002",
              local_date: "2026-10-21",
              started_at: "2026-10-21T10:00:00.000Z",
              received_at: "2026-10-21T10:30:00.000Z",
              author: ANNA,
              done: false,
              comment: null,
              photos: [],
            },
          ],
        }),
      ),
    );
    await open(fake, `/projects/${IDS.project}/tasks/${task(1).id}`, supervisor());
    expect(await screen.findByRole("heading", { name: "Task: SHOP-1 · Shop 1" })).toBeTruthy();
    expect(screen.getByText("Task 1")).toBeTruthy();
    const facts = screen.getByLabelText("Task details");
    // 09:30Z is 11:30 in Warsaw (CEST).
    expect(facts.textContent).toContain("21 Oct 2026, 11:30 · open visit");
    expect(screen.getByRole("img", { name: "Example" }).getAttribute("src")).toBe(
      "https://photos.example.test/example.jpg",
    );
    // A done task is not changed.
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel task" })).toBeNull();

    const results = screen.getByRole("list", { name: "Results" });
    const [first, second] = within(results).getAllByRole("listitem");
    expect(first?.textContent).toContain("Done");
    expect(first?.textContent).toContain("closed the task");
    expect(first?.textContent).toContain("New display is up");
    expect(
      within(first as HTMLElement)
        .getByRole("img", { name: "Task photo 1 of Anna Field" })
        .getAttribute("src"),
    ).toBe(PHOTO_URL);
    expect(within(first as HTMLElement).getByText("Waiting for upload")).toBeTruthy();
    expect(
      within(first as HTMLElement)
        .getByRole("link", { name: "Open visit" })
        .getAttribute("href"),
    ).toBe(`/projects/${IDS.project}/visits/${VISIT_ID}`);
    expect(second?.textContent).toContain("Not marked done");
    expect(second?.textContent).toContain("No comment");
  });

  test("an open task: edit the text and date, then cancel it", async () => {
    let current = card();
    const patches: unknown[] = [];
    const fake = server()
      .on(`GET ${P}/tasks/${task(1).id}`, () => json(200, current))
      .on(`PATCH ${P}/tasks/${task(1).id}`, async (r) => {
        const body = (await r.json()) as { description?: string; status?: string };
        patches.push(body);
        current = {
          ...current,
          ...(body.description ? { description: body.description } : {}),
          ...(body.status ? { status: "cancelled", cancelled_at: "2026-10-21T10:00:00.000Z" } : {}),
        };
        return json(200, current);
      });
    await open(fake, `/projects/${IDS.project}/tasks/${task(1).id}`);
    const u = userEvent.setup();
    expect(await screen.findByText(/No visit has sent a result yet/)).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Edit" }));
    const form = screen.getByRole("form", { name: "Edit task" });
    const text = within(form).getByLabelText("Task");
    await u.clear(text);
    await u.type(text, "Photograph the shelf");
    await u.click(within(form).getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Saved: the employee gets the change/)).toBeTruthy();
    expect(patches).toEqual([{ description: "Photograph the shelf" }]);
    expect(screen.getByText("Photograph the shelf")).toBeTruthy();

    await u.click(screen.getByRole("button", { name: "Cancel task" }));
    await u.click(screen.getByRole("button", { name: "Yes, cancel task" }));
    expect(await screen.findByText(/Cancelled: the task leaves the phone/)).toBeTruthy();
    expect(patches.at(-1)).toEqual({ status: "cancelled" });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Edit" })).toBeNull());
  });

  test("an open task set to the user themselves: no Edit or Cancel (ADR-0054 п. 1)", async () => {
    const fake = server().on(`GET ${P}/tasks/${task(1).id}`, () =>
      json(200, card({ can_change: false })),
    );
    await open(fake, `/projects/${IDS.project}/tasks/${task(1).id}`);
    expect(await screen.findByText(/No visit has sent a result yet/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel task" })).toBeNull();
  });

  test("a task the user does not see", async () => {
    const fake = server().on(`GET ${P}/tasks/${task(9).id}`, () => refused(404, "No such task"));
    await open(fake, `/projects/${IDS.project}/tasks/${task(9).id}`);
    expect(await screen.findByText("No such task in this project.")).toBeTruthy();
  });
});
