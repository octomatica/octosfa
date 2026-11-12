// Visits of a project and the card of a visit (task 1.11, S1-A1, S1-6) on a fake API.
import type { components } from "@sfa/api-client";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { App } from "@/app";
import { VISITS_PAGE_SIZE } from "@/features/queries";
import type { Api } from "@/lib/api";
import type { SessionUser } from "@/lib/session";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  platformAdmin,
  projectAdmin,
  refused,
  sessionBody,
  user,
} from "@/testing/fake-api";
import { openSection, projectMenu } from "@/testing/project-menu";

type VisitSummary = components["schemas"]["VisitSummary"];
type VisitDetail = components["schemas"]["VisitDetail"];

const API = "/api/admin/v1";
const PROJECT = {
  id: IDS.project,
  tenant_id: IDS.tenant,
  name: "Demo Merch",
  status: "draft",
  timezone: "Europe/Warsaw",
  language: "en",
  photo_retention_months: 12,
  created_at: "2026-10-15T08:00:00.000Z",
};
const ANNA = { id: "0c000000-0000-4000-8000-000000000005", name: "Anna Field" };
const BOB = { id: "0c000000-0000-4000-8000-000000000006", name: "Bob Super" };

const summary = (n: number, overrides: Partial<VisitSummary> = {}): VisitSummary => ({
  id: `0e000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  local_date: "2026-10-17",
  status: "completed",
  started_at: "2026-10-17T07:00:00.000Z",
  finished_at: "2026-10-17T07:25:00.000Z",
  start: { latitude: 52.23, longitude: 21.01, accuracy_m: 8 },
  finish: { latitude: 52.23, longitude: 21.01, accuracy_m: null },
  outlet: {
    id: "0d000000-0000-4000-8000-000000000001",
    external_code: `SHOP-${n}`,
    name: `Shop ${n}`,
    address: "Main st 1",
    city: "Warsaw",
    timezone: "Europe/Warsaw",
  },
  author: ANNA,
  planned: false,
  duration_seconds: null,
  duration_flag: null,
  outside_geofence: null,
  corrected_at: null,
  ...overrides,
});

const PHOTO_URL = "https://photos.example.test/p/1.jpg?X-Amz-Signature=abc";

const detail = (overrides: Partial<VisitDetail> = {}): VisitDetail => ({
  ...summary(1),
  config_version: 3,
  template: {
    key: "slice1_visit",
    title: "Slice 1 visit",
    min_minutes: null,
    max_minutes: null,
    blocks: [
      {
        key: "before",
        title: "Before work",
        repeat: "single",
        products: [],
        questions: [{ key: "shelf_photo_before", label: "Shelf before", type: "photo" }],
      },
      {
        key: "checks",
        title: "Checks",
        repeat: "single",
        products: [],
        questions: [
          { key: "display_ok", label: "Display in place?", type: "boolean" },
          { key: "price_tags_ok", label: "Price tags in place?", type: "boolean" },
          { key: "promo_photo", label: "Promo stand", type: "photo" },
        ],
      },
    ],
  },
  currency: "PLN",
  context: null,
  revision: 1,
  device_time: "2026-10-17T07:26:00.000Z",
  received_at: "2026-10-17T07:27:00.000Z",
  clock_skew_seconds: -60,
  clock_skew_flagged: false,
  distance_m: null,
  cancel_reason: null,
  cancel_comment: null,
  cancelled_at: null,
  task_results: [],
  orders: [],
  answers: [
    { question_key: "shelf_photo_before", product_id: null, value: ["p1", "p2"] },
    { question_key: "display_ok", product_id: null, value: false },
    { question_key: "legacy_question", product_id: null, value: "kept" },
    { question_key: "legacy_count", product_id: null, value: { count: 3 } },
  ],
  photos: [
    {
      id: "0f000000-0000-4000-8000-000000000001",
      question_key: "shelf_photo_before",
      product_id: null,
      taken_at: "2026-10-17T07:02:00.000Z",
      source: "camera",
      location: null,
      status: "uploaded",
      uploaded_at: "2026-10-17T08:00:00.000Z",
      size_bytes: 1000,
      url: PHOTO_URL,
      url_expires_at: "2026-10-17T08:15:00.000Z",
      deleted_at: null,
    },
    {
      id: "0f000000-0000-4000-8000-000000000002",
      question_key: "shelf_photo_before",
      product_id: null,
      taken_at: "2026-10-17T07:03:00.000Z",
      source: "camera",
      location: null,
      status: "pending",
      uploaded_at: null,
      size_bytes: null,
      url: null,
      url_expires_at: null,
      deleted_at: null,
    },
    {
      id: "0f000000-0000-4000-8000-000000000003",
      question_key: "orphan_photo",
      product_id: null,
      taken_at: "2026-10-17T07:04:00.000Z",
      source: "camera",
      location: null,
      status: "uploaded",
      uploaded_at: "2026-10-17T08:00:00.000Z",
      size_bytes: 1000,
      // Storage not configured: uploaded, but no link.
      url: null,
      url_expires_at: null,
      deleted_at: null,
    },
  ],
  ...overrides,
});

const VISITS = `GET ${API}/projects/${IDS.project}/visits`;
const card = (id: string) => `GET ${API}/projects/${IDS.project}/visits/${id}`;

function server(visits: VisitSummary[] = [summary(1), summary(2, { start: null, author: BOB })]) {
  return new FakeServer()
    .on(`GET ${API}/projects/${IDS.project}`, () => json(200, PROJECT))
    .on(`GET ${API}/tenants/${IDS.tenant}/projects`, () => json(200, [PROJECT]))
    .on(`GET ${API}/tenants`, () => json(200, []))
    .on(VISITS, () => json(200, { visits, next_cursor: null }))
    .on(`GET ${API}/projects/${IDS.project}/visit-authors`, () => json(200, [ANNA, BOB]))
    .on(card(summary(1).id), () => json(200, detail()));
}

async function open(
  fake: FakeServer,
  path = `/projects/${IDS.project}/visits`,
  who: SessionUser = projectAdmin(),
) {
  const body = sessionBody(who);
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api: Api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({ initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

const listRequests = (fake: FakeServer) =>
  fake.requests
    .filter((r) => `${r.method} ${new URL(r.url).pathname}` === VISITS)
    .map((r) => new URL(r.url).searchParams);

const member = (role: SessionUser["memberships"][number]["role"]) =>
  user({ memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role }] });

describe("navigation", () => {
  test("Project admin: «Visits» in the menu of a project", async () => {
    const history = await open(server(), "/projects");
    await openSection("Demo Merch", "Visits");
    expect(await screen.findByRole("heading", { name: "Visits: Demo Merch" })).toBeTruthy();
    expect(history.location.pathname).toBe(`/projects/${IDS.project}/visits`);
  });

  test("an observer: the visits, not the agency's work or setup (5.11, В1)", async () => {
    await open(server(), `/projects/${IDS.project}/visits`, member("observer"));
    const menu = await projectMenu();
    expect(menu.getByRole("link", { name: "Visits" })).toBeTruthy();
    for (const section of [
      "Rejected uploads",
      "Tasks",
      "Visit template",
      "Outlets",
      "Settings",
      "Visit plan",
      "Users",
    ]) {
      expect(menu.queryByRole("link", { name: section })).toBeNull();
    }
  });

  test("an observer of a project hiding names: no employee filter, authors not asked (S5-9)", async () => {
    const hidden = { ...PROJECT, hide_staff_names: true };
    const fake = server([summary(1, { author: { id: ANNA.id, name: "Staff member" } })]).on(
      `GET ${API}/projects/${IDS.project}`,
      () => json(200, hidden),
    );
    await open(fake, `/projects/${IDS.project}/visits`, member("observer"));
    expect(await screen.findByText("Staff member")).toBeTruthy();
    expect(screen.queryByLabelText("Employee")).toBeNull();
    expect(fake.requests.some((r) => r.url.endsWith("/visit-authors"))).toBe(false);
  });

  test("an observer of a project showing names keeps the employee filter", async () => {
    await open(server(), `/projects/${IDS.project}/visits`, member("observer"));
    const filter = await screen.findByLabelText("Employee");
    expect(await within(filter).findByRole("option", { name: "Anna Field" })).toBeTruthy();
  });

  test("an observer reads task results without a link to the task screen", async () => {
    const taskId = "1a000000-0000-4000-8000-000000000001";
    const fake = server().on(card(summary(1).id), () =>
      json(
        200,
        detail({
          task_results: [
            {
              task: {
                id: taskId,
                description: "Photograph the new display",
                due_date: "2026-10-17",
                photo_required: false,
              },
              task_id: taskId,
              done: true,
              comment: null,
              photos: [],
            },
          ],
        }),
      ),
    );
    await open(fake, `/projects/${IDS.project}/visits/${summary(1).id}`, member("observer"));
    const results = await screen.findByRole("list", { name: "Task results" });
    expect(results.textContent).toContain("Photograph the new display");
    expect(within(results).queryByRole("link")).toBeNull();
  });

  test("a supervisor gets the visits and refused uploads, not the project setup (4.5)", async () => {
    await open(server(), `/projects/${IDS.project}/visits`, member("supervisor"));
    const menu = await projectMenu();
    expect(menu.getByRole("link", { name: "Visits" })).toBeTruthy();
    expect(menu.getByRole("link", { name: "Rejected uploads" })).toBeTruthy();
    // Task 4.9: the tasks of the team too.
    expect(menu.getByRole("link", { name: "Tasks" })).toBeTruthy();
    for (const section of ["Outlets", "Settings", "Visit plan", "Products"]) {
      expect(menu.queryByRole("link", { name: section })).toBeNull();
    }
  });

  test("Platform admin: a project of a client has its visits and rejected uploads in the menu", async () => {
    await open(server(), `/tenants/${IDS.tenant}`, platformAdmin());
    await openSection("Demo Merch", "Visits");
    expect(await screen.findByRole("heading", { name: "Visits: Demo Merch" })).toBeTruthy();
    expect((await projectMenu()).getByRole("link", { name: "Rejected uploads" })).toBeTruthy();
  });
});

describe("list", () => {
  test("rows with local times, outlet, employee and coordinates", async () => {
    await open(server());
    const grid = await screen.findByRole("region", { name: "Visits" });
    const first = await within(grid).findByRole("link", {
      name: "Open visit at SHOP-1 on 2026-10-17",
    });
    expect(first.textContent).toBe("SHOP-1 · Shop 1");
    // 07:00Z is 09:00 in Warsaw (CEST).
    expect(within(grid).getAllByText("09:00")).toHaveLength(2);
    expect(within(grid).getAllByText("09:25")).toHaveLength(2);
    expect(within(grid).getByText("Anna Field")).toBeTruthy();
    expect(within(grid).getByText("Bob Super")).toBeTruthy();
    expect(within(grid).getByText("52.23000, 21.01000 (±8 m)")).toBeTruthy();
    expect(within(grid).getByText("No coordinates")).toBeTruthy();
    expect(within(grid).getAllByText("Completed")).toHaveLength(2);
    expect(screen.getByText("2 visits")).toBeTruthy();
  });

  test("filters by local date and employee go to the API; clearing them resets", async () => {
    const fake = server();
    await open(fake);
    await screen.findByRole("region", { name: "Visits" });
    await userEvent.type(screen.getByLabelText("From"), "2026-10-15");
    await userEvent.type(screen.getByLabelText("To"), "2026-10-16");
    await userEvent.selectOptions(screen.getByLabelText("Employee"), BOB.id);
    await waitFor(() => {
      const last = listRequests(fake).at(-1);
      expect(last?.get("from")).toBe("2026-10-15");
      expect(last?.get("to")).toBe("2026-10-16");
      expect(last?.get("user_id")).toBe(BOB.id);
      expect(last?.get("limit")).toBe(String(VISITS_PAGE_SIZE));
      expect(last?.has("cursor")).toBe(false);
    });
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => {
      const last = listRequests(fake).at(-1);
      expect([...(last?.keys() ?? [])]).toEqual(["limit"]);
    });
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
  });

  test("Load more continues from the cursor of the previous page", async () => {
    const fake = server().on(VISITS, (r) => {
      const cursor = new URL(r.url).searchParams.get("cursor");
      return cursor === "c1"
        ? json(200, { visits: [summary(3)], next_cursor: null })
        : json(200, { visits: [summary(1), summary(2)], next_cursor: "c1" });
    });
    await open(fake);
    expect(await screen.findByText("2 visits shown")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("3 visits")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
    expect(listRequests(fake).map((q) => q.get("cursor"))).toEqual([null, "c1"]);
  });

  test("no visits yet, or none matching the filters", async () => {
    await open(server([]));
    expect(await screen.findByText("No visits yet.")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("From"), "2026-10-15");
    expect(await screen.findByText("No visits match.")).toBeTruthy();
  });

  test("an unfinished visit has no end; one visit is «1 visit»", async () => {
    await open(server([summary(1, { finished_at: null, status: "in_progress" })]));
    const grid = await screen.findByRole("region", { name: "Visits" });
    expect(await within(grid).findByText("In progress")).toBeTruthy();
    expect(within(grid).queryByText("09:25")).toBeNull();
    expect(screen.getByText("1 visit")).toBeTruthy();
  });

  test("a refused list says why", async () => {
    const message =
      "Only Platform admin, the Project admin and supervisors see the visits of the project";
    const fake = server().on(VISITS, () => refused(403, message));
    await open(fake, undefined, member("observer"));
    expect(await screen.findByText(`Could not load: ${message}`)).toBeTruthy();
  });

  test("a row opens the card of the visit", async () => {
    const history = await open(server());
    await userEvent.click(
      await screen.findByRole("link", { name: "Open visit at SHOP-1 on 2026-10-17" }),
    );
    expect(await screen.findByRole("heading", { name: "Visit: SHOP-1 · Shop 1" })).toBeTruthy();
    expect(history.location.pathname).toBe(`/projects/${IDS.project}/visits/${summary(1).id}`);
  });
});

describe("card", () => {
  const cardPath = `/projects/${IDS.project}/visits/${summary(1).id}`;

  test("outlet, employee, local times, coordinates and the template", async () => {
    await open(server(), cardPath);
    const facts = await screen.findByLabelText("Visit details");
    const text = facts.textContent ?? "";
    expect(text).toContain("SHOP-1 · Shop 1");
    expect(text).toContain("Main st 1, Warsaw");
    expect(text).toContain("Anna Field");
    expect(text).toContain("2026-10-17");
    expect(text).toContain("17 Oct 2026, 09:00 (Europe/Warsaw)");
    expect(text).toContain("17 Oct 2026, 09:25 (Europe/Warsaw)");
    expect(text).toContain("52.23000, 21.01000 (±8 m)");
    expect(text).toContain("52.23000, 21.01000");
    expect(text).toContain("Slice 1 visit, config version 3");
  });

  test("answers by blocks; photos uploaded or waiting for upload", async () => {
    await open(server(), cardPath);
    const before = await screen.findByRole("list", { name: "Before work" });
    const shots = within(before).getAllByRole("figure");
    expect(shots.map((f) => f.getAttribute("aria-label"))).toEqual([
      "Photo Shelf before 1",
      "Photo Shelf before 2",
    ]);
    const [uploaded, pending] = shots;
    expect(within(uploaded as HTMLElement).getByText("Uploaded")).toBeTruthy();
    expect(
      (
        within(uploaded as HTMLElement).getByRole("img", {
          name: "Shelf before 1",
        }) as HTMLImageElement
      ).src,
    ).toBe(PHOTO_URL);
    expect(within(pending as HTMLElement).getByText("Waiting for upload")).toBeTruthy();
    expect(within(pending as HTMLElement).queryByRole("img")).toBeNull();

    const checks = screen.getByRole("list", { name: "Checks" });
    const items = within(checks).getAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual([
      "Display in place?No",
      "Price tags in place?—",
      "Promo standNo photos",
    ]);

    const other = screen.getByRole("list", { name: "Other answers" });
    expect(within(other).getByText("kept")).toBeTruthy();
    expect(within(other).getByText('{"count":3}')).toBeTruthy();
    const orphan = within(other).getByRole("figure", { name: "Photo orphan_photo 1" });
    expect(within(orphan).getByText("No preview")).toBeTruthy();
    expect(within(orphan).getByText("Uploaded")).toBeTruthy();
  });

  test("a photo deleted by retention: the plate with the day (task 7.4, S7-3)", async () => {
    const [first, ...rest] = detail().photos;
    const deleted = {
      ...(first as VisitDetail["photos"][number]),
      url: null,
      url_expires_at: null,
      deleted_at: "2027-01-14T23:30:00.000Z",
    };
    const fake = server().on(card(summary(1).id), () =>
      json(200, detail({ photos: [deleted, ...rest] })),
    );
    await open(fake, cardPath);
    const before = await screen.findByRole("list", { name: "Before work" });
    const shot = within(before).getByRole("figure", { name: "Photo Shelf before 1" });
    expect(within(shot).getByText("Deleted by retention policy, 15 Jan 2027")).toBeTruthy();
    expect(within(shot).queryByRole("img")).toBeNull();
  });

  test("S1-6: a visit without coordinates says so; an unknown template keeps the answers", async () => {
    const fake = server().on(card(summary(1).id), () =>
      json(
        200,
        detail({
          start: null,
          finish: null,
          finished_at: null,
          template: null,
          outlet: { ...summary(1).outlet, address: null, city: null },
        }),
      ),
    );
    await open(fake, cardPath);
    const facts = await screen.findByLabelText("Visit details");
    // Start, finish and the distance to the outlet (task 3.6).
    expect(within(facts).getAllByText("No coordinates")).toHaveLength(3);
    expect(facts.textContent).toContain("Unknown template, config version 3");
    expect(facts.textContent).toContain("Address—");
    const other = screen.getByRole("list", { name: "Other answers" });
    expect(within(other).getByText("display_ok")).toBeTruthy();
    expect(within(other).getByText("No")).toBeTruthy();
  });

  test("task results: the task, «done», the comment and the photos (4.9)", async () => {
    const taskId = "1a000000-0000-4000-8000-000000000001";
    const fake = server().on(card(summary(1).id), () =>
      json(
        200,
        detail({
          task_results: [
            {
              task: {
                id: taskId,
                description: "Photograph the new display",
                due_date: "2026-10-17",
                photo_required: true,
              },
              task_id: taskId,
              done: true,
              comment: "Display is up",
              photos: [
                {
                  id: "0f000000-0000-4000-8000-0000000000a1",
                  taken_at: "2026-10-17T07:10:00.000Z",
                  source: "camera",
                  location: null,
                  status: "uploaded",
                  uploaded_at: "2026-10-17T08:00:00.000Z",
                  size_bytes: 1000,
                  url: PHOTO_URL,
                  url_expires_at: "2026-10-17T08:15:00.000Z",
                  deleted_at: null,
                },
              ],
            },
          ],
        }),
      ),
    );
    await open(fake, cardPath);
    const results = await screen.findByRole("list", { name: "Task results" });
    expect(
      within(results)
        .getByRole("link", { name: "Photograph the new display" })
        .getAttribute("href"),
    ).toBe(`/projects/${IDS.project}/tasks/${taskId}`);
    expect(results.textContent).toContain("due 17 Oct 2026");
    expect(results.textContent).toContain("Done");
    expect(results.textContent).toContain("Display is up");
    expect(
      within(results)
        .getByRole("img", { name: "Task photo 1 Photograph the new display" })
        .getAttribute("src"),
    ).toBe(PHOTO_URL);
    // 07:10Z is 09:10 in Warsaw: the outlet's zone.
    expect(results.textContent).toContain("Taken 17 Oct 2026, 09:10");
  });

  test("a visit without task results has no Tasks block", async () => {
    await open(server(), cardPath);
    await screen.findByLabelText("Visit details");
    expect(screen.queryByRole("list", { name: "Task results" })).toBeNull();
  });

  test("O-7: «order placed» with links to the orders of the visit (O.16)", async () => {
    const orders = [
      { id: "1b000000-0000-4000-8000-000000000005", number: 5 },
      { id: "1b000000-0000-4000-8000-000000000012", number: 12 },
    ];
    const fake = server().on(card(summary(1).id), () => json(200, detail({ orders })));
    await open(fake, cardPath);
    const facts = await screen.findByLabelText("Visit details");
    expect(facts.textContent).toContain("OrderOrder placed:No. 5No. 12");
    for (const o of orders) {
      const link = within(facts).getByRole("link", { name: `Open order No. ${o.number}` });
      expect(link.getAttribute("href")).toBe(`/projects/${IDS.project}/orders/${o.id}`);
    }
  });

  test("a visit without orders has no order row", async () => {
    await open(server(), cardPath);
    const facts = await screen.findByLabelText("Visit details");
    expect(facts.textContent).not.toContain("Order placed");
  });

  test("an unknown visit: not found", async () => {
    await open(server(), `/projects/${IDS.project}/visits/0e000000-0000-4000-8000-0000000000ff`);
    expect(await screen.findByText("No such visit in this project.")).toBeTruthy();
  });

  test("another refusal: its message", async () => {
    const fake = server().on(card(summary(1).id), () => refused(403, "No access"));
    await open(fake, cardPath);
    expect(await screen.findByText("Could not load: No access")).toBeTruthy();
  });

  test("back to the list", async () => {
    const history = await open(server(), cardPath);
    await userEvent.click(await screen.findByRole("link", { name: "← Visits" }));
    expect(await screen.findByRole("heading", { name: "Visits: Demo Merch" })).toBeTruthy();
    expect(history.location.pathname).toBe(`/projects/${IDS.project}/visits`);
  });
});

describe("S2-A1: card with all types and answers by SKU", () => {
  const cardPath = `/projects/${IDS.project}/visits/${summary(1).id}`;
  const SKU1 = "0e000000-0000-4000-8000-0000000000c1";
  const SKU2 = "0e000000-0000-4000-8000-0000000000c2";
  const OPTIONS = [
    { key: "oos", label: "Out of stock" },
    { key: "delisted", label: "Delisted" },
  ];
  const q = (key: string, type: string, extra: object = {}) => ({
    key,
    label: key,
    type,
    ...extra,
  });
  const gallery = {
    ...(detail().photos[0] as VisitDetail["photos"][number]),
    id: "0f000000-0000-4000-8000-000000000009",
    question_key: "sku_photo",
    product_id: SKU1,
    source: "gallery" as const,
    // 18:00 in Warsaw the day before the visit.
    taken_at: "2026-10-16T16:00:00.000Z",
  };
  const allTypes = detail({
    context: { outlet: { chain: "Lidl", format: "super" } },
    template: {
      key: "all",
      title: "All types",
      min_minutes: null,
      max_minutes: null,
      blocks: [
        {
          key: "general",
          title: "General",
          repeat: "single",
          products: [],
          questions: [
            q("flag", "boolean"),
            q("count", "number", { unit: "pcs" }),
            q("price", "money"),
            q("note", "text"),
            q("reason", "select", { options: OPTIONS }),
            q("issues", "multiselect", { options: OPTIONS }),
            q("expiry", "date"),
            q("period", "daterange"),
          ],
        },
        {
          key: "avail",
          title: "Availability",
          repeat: "per_product",
          products: [
            { id: SKU1, external_code: "SKU-1", name: "Cola", attrs: { brand: "X" } },
            { id: SKU2, external_code: "SKU-2", name: "Water", attrs: null },
          ],
          questions: [
            q("on_shelf", "boolean"),
            q("sku_price", "money"),
            q("oos_reason", "select", { options: OPTIONS }),
            q("sku_photo", "photo"),
          ],
        },
        { key: "empty", title: "Promo SKU", repeat: "per_product", products: [], questions: [] },
      ],
    },
    answers: [
      { question_key: "flag", product_id: null, value: true },
      { question_key: "count", product_id: null, value: 12 },
      { question_key: "price", product_id: null, value: "12.50" },
      { question_key: "note", product_id: null, value: "All good" },
      { question_key: "reason", product_id: null, value: "delisted" },
      { question_key: "issues", product_id: null, value: ["oos", "delisted"] },
      { question_key: "expiry", product_id: null, value: "2026-12-31" },
      { question_key: "period", product_id: null, value: { from: "2026-10-01", to: "2026-10-31" } },
      { question_key: "on_shelf", product_id: SKU1, value: true },
      { question_key: "sku_price", product_id: SKU1, value: "4.99" },
      { question_key: "sku_photo", product_id: SKU1, value: [gallery.id] },
      { question_key: "on_shelf", product_id: SKU2, value: false },
      { question_key: "oos_reason", product_id: SKU2, value: "oos" },
    ],
    photos: [gallery],
  });

  test("answers of all types are readable; SKU answers are a table; gallery photos are marked", async () => {
    await open(
      server().on(card(summary(1).id), () => json(200, allTypes)),
      cardPath,
    );
    const general = await screen.findByRole("list", { name: "General" });
    expect(
      within(general)
        .getAllByRole("listitem")
        .map((i) => i.textContent),
    ).toEqual([
      "flagYes",
      "count12 pcs",
      "price12.50 PLN",
      "noteAll good",
      "reasonDelisted",
      "issuesOut of stock, Delisted",
      "expiry31 Dec 2026",
      "periodFrom 1 Oct 2026 to 31 Oct 2026",
    ]);

    const table = screen.getByRole("table", { name: "Availability" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["SKU", "on_shelf", "sku_price", "oos_reason", "sku_photo"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getByRole("rowheader").textContent)).toEqual([
      "SKU-1 · Colabrand: X",
      "SKU-2 · Water",
    ]);
    expect((await screen.findByLabelText("Visit details")).textContent).toContain(
      "Outlet attributes at startchain: Lidl, format: super",
    );
    const cells = (r: HTMLElement) =>
      within(r)
        .getAllByRole("cell")
        .map((c) => c.textContent);
    const [cola, water] = rows as [HTMLElement, HTMLElement];
    expect(cells(water)).toEqual(["No", "—", "Out of stock", "No photos"]);
    expect(cells(cola).slice(0, 3)).toEqual(["Yes", "4.99 PLN", "—"]);
    const shot = within(cola).getByRole("figure", { name: "Photo sku_photo SKU-1 1" });
    expect(within(shot).getByText("From gallery, taken 16 Oct 2026, 18:00")).toBeTruthy();

    expect(screen.getByText("No SKU")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Other answers" })).toBeNull();
  });

  test("a camera photo has no gallery mark", async () => {
    await open(server(), cardPath);
    const before = await screen.findByRole("list", { name: "Before work" });
    expect(within(before).queryByText(/From gallery/)).toBeNull();
  });
});

describe("slice 3: plan, duration, geofence, cancellation, correction (task 3.6)", () => {
  const corrected = summary(5, {
    planned: true,
    duration_seconds: 120,
    duration_flag: "short",
    outside_geofence: true,
    corrected_at: "2026-10-17T09:30:00.000Z",
  });
  const cancelled = summary(6, {
    status: "cancelled",
    finished_at: null,
    finish: null,
    duration_seconds: 3725,
    outside_geofence: false,
  });

  test("the list shows the plan, duration with its flag, geofence and «corrected»", async () => {
    await open(server([corrected, cancelled, summary(1)]));
    const grid = await screen.findByRole("region", { name: "Visits" });
    const row = (n: number) =>
      within(grid)
        .getByRole("link", { name: `Open visit at SHOP-${n} on 2026-10-17` })
        .closest("[role=row]") as HTMLElement;
    await within(grid).findByText("Completed, corrected");
    expect(within(row(5)).getByText("Planned")).toBeTruthy();
    expect(within(row(5)).getByText("2 min, too short")).toBeTruthy();
    expect(within(row(5)).getByText("Outside")).toBeTruthy();
    expect(within(row(5)).getByText("Completed, corrected")).toBeTruthy();
    expect(within(row(6)).getByText("Unplanned")).toBeTruthy();
    expect(within(row(6)).getByText("1 h 2 min")).toBeTruthy();
    expect(within(row(6)).getByText("Inside")).toBeTruthy();
    expect(within(row(6)).getByText("Cancelled")).toBeTruthy();
    // A visit of an older app build: no duration, no coordinates for the geofence.
    expect(within(row(1)).getAllByText("—")).toHaveLength(2);
  });

  test("status and plan filters go to the API", async () => {
    const fake = server();
    await open(fake);
    await screen.findByRole("region", { name: "Visits" });
    await userEvent.selectOptions(screen.getByLabelText("Status"), "cancelled");
    await userEvent.selectOptions(screen.getByLabelText("Plan"), "planned");
    await waitFor(() => {
      const last = listRequests(fake).at(-1);
      expect(last?.get("status")).toBe("cancelled");
      expect(last?.get("planned")).toBe("true");
    });
    await userEvent.selectOptions(screen.getByLabelText("Plan"), "unplanned");
    await waitFor(() => expect(listRequests(fake).at(-1)?.get("planned")).toBe("false"));
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => {
      const last = listRequests(fake).at(-1);
      expect([...(last?.keys() ?? [])]).toEqual(["limit"]);
    });
  });

  test("the card of a corrected visit: revision, duration bound, distance, device clock", async () => {
    const visit = detail({
      ...corrected,
      id: summary(1).id,
      revision: 2,
      distance_m: 1250,
      clock_skew_seconds: 900,
      clock_skew_flagged: true,
      template: { ...(detail().template as VisitDetail["template"] & object), min_minutes: 5 },
    });
    await open(
      server().on(card(summary(1).id), () => json(200, visit)),
      `/projects/${IDS.project}/visits/${summary(1).id}`,
    );
    const facts = await screen.findByLabelText("Visit details");
    const value = (term: string) => within(facts).getByText(term).nextElementSibling as HTMLElement;
    expect(value("Plan").textContent).toBe("Planned visit");
    expect(value("Status").textContent).toBe("Completed, corrected");
    expect(value("Revision").textContent).toBe("2, corrected 17 Oct 2026, 11:30 (Europe/Warsaw)");
    expect(value("Duration").textContent).toBe("2 min, shorter than 5 min");
    expect(value("Duration").className).toContain("text-warning");
    expect(value("Distance").textContent).toBe("1.3 km from the outlet, outside the geofence");
    expect(value("Distance").className).toContain("text-warning");
    expect(value("Device clock").textContent).toBe("15 min ahead, check the times");
    expect(value("Device clock").className).toContain("text-warning");
    expect(within(facts).queryByText("Cancellation reason")).toBeNull();
    // Answers are shown as usual.
    expect(await screen.findByRole("list", { name: "Checks" })).toBeTruthy();
  });

  test("the card of a cancelled visit: reason, comment, time, no answers", async () => {
    const visit = detail({
      ...cancelled,
      id: summary(1).id,
      cancel_reason: { key: "outlet_closed", name: "Outlet closed" },
      cancel_comment: "Closed for inventory",
      cancelled_at: "2026-10-17T07:05:00.000Z",
      clock_skew_seconds: -40,
      answers: [],
      photos: [],
    });
    await open(
      server().on(card(summary(1).id), () => json(200, visit)),
      `/projects/${IDS.project}/visits/${summary(1).id}`,
    );
    const facts = await screen.findByLabelText("Visit details");
    const value = (term: string) => within(facts).getByText(term).nextElementSibling as HTMLElement;
    expect(value("Status").textContent).toBe("Cancelled");
    expect(value("Cancellation reason").textContent).toBe("Outlet closed");
    expect(value("Comment").textContent).toBe("Closed for inventory");
    expect(value("Cancelled at").textContent).toBe("17 Oct 2026, 09:05 (Europe/Warsaw)");
    expect(value("Distance").textContent).toBe("Not computed");
    expect(value("Device clock").textContent).toBe("1 min behind");
    expect(within(facts).queryByText("Finished")).toBeNull();
    expect(
      screen.getByText(
        "The visit was cancelled before it was finished: it has no answers or photos.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Checks" })).toBeNull();
  });
});
