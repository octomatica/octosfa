// The photo report (task 5.8, S5-5): the feed by visits, pages by scrolling, filters in the URL and
// the query, the full-size photo and the link to the visit — on a fake API.
import type { components } from "@sfa/api-client";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { App } from "@/app";
import type { Api } from "@/lib/api";
import type { SessionUser } from "@/lib/session";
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

type Schemas = components["schemas"];
type PhotoReportItem = Schemas["PhotoReportItem"];
type PhotoReportVisit = Schemas["PhotoReportVisit"];
type PhotoReportPage = Schemas["PhotoReportPage"];
type ReportColumn = Schemas["ReportColumn"];
type ReportResult = Schemas["ReportResult"];

const API = "/api/admin/v1";
const P = `${API}/projects/${IDS.project}`;
const PHOTOS_ID = "0b000000-0000-4000-8000-000000000006";
const PATH = `/projects/${IDS.project}/reports/${PHOTOS_ID}`;
const ANNA = "0c000000-0000-4000-8000-000000000005";
const BOB = "0c000000-0000-4000-8000-000000000006";
const SHOP = "0d000000-0000-4000-8000-000000000001";
const SKU = "0e000000-0000-4000-8000-000000000001";
const V1 = "0f000000-0000-4000-8000-000000000001";
const V2 = "0f000000-0000-4000-8000-000000000002";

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

const PHOTOS = {
  id: PHOTOS_ID,
  template_key: "photos",
  title: "Photo report",
  visible_to_client: true,
  missing_params: [],
  views: [
    {
      schema_version: 1,
      title: "Photo report",
      view: "photos",
      filters: { field: "sys.date", op: "between", value: { relative: "last_7_days" } },
    },
  ],
};

const photo = (n: number, over: Partial<PhotoReportItem> = {}): PhotoReportItem => ({
  id: `0a100000-0000-4000-8000-00000000000${n}`,
  question_key: "shelf_before",
  question_label: "Shelf before",
  task_id: null,
  product: null,
  taken_at: "2026-10-20T08:05:00.000Z",
  source: "camera",
  old_photo: false,
  thumb_url: `https://b2.example.test/p${n}_400.jpg?sig`,
  url: `https://b2.example.test/p${n}.jpg?sig`,
  url_expires_at: "2026-10-20T08:20:00.000Z",
  deleted_at: null,
  ...over,
});

const visit = (id: string, photos: PhotoReportItem[], over: Partial<PhotoReportVisit> = {}) =>
  ({
    visit_id: id,
    visit_date: "2026-10-20",
    started_at: "2026-10-20T08:00:00.000Z",
    status: "completed",
    // The outlet's zone (UTC+1 in October), not the project's Warsaw (UTC+2).
    outlet: {
      id: SHOP,
      name: "Shop 1",
      address: "Main St 1",
      chain: "Zabka",
      timezone: "Europe/Lisbon",
    },
    user: { id: ANNA, name: "Anna Field" },
    photos,
    ...over,
  }) satisfies PhotoReportVisit;

const BEFORE = photo(1);
const AFTER = photo(2, {
  question_key: "shelf_after",
  question_label: "Shelf after",
  product: { id: SKU, name: "Cola 0.5" },
  taken_at: "2026-10-20T08:15:00.000Z",
  source: "gallery",
  old_photo: true,
});
const TASK = photo(3, { question_key: null, question_label: null, task_id: SHOP, thumb_url: null });
/** Deleted by retention (task 7.4): no links, a plate. */
const OTHER = photo(4, {
  question_key: "fridge",
  question_label: "Fridge",
  deleted_at: "2027-01-14T23:30:00.000Z",
  thumb_url: null,
  url: null,
  url_expires_at: null,
});

const FIRST: PhotoReportPage = { visits: [visit(V1, [BEFORE])], next_cursor: "c1" };
const SECOND: PhotoReportPage = {
  visits: [
    visit(V1, [AFTER]),
    visit(V2, [TASK, OTHER], {
      visit_date: "2026-10-19",
      status: "cancelled",
      // No zone in the marts: the project's.
      outlet: { id: SHOP, name: "Shop 1", address: "Main St 1", chain: "Zabka", timezone: null },
      user: { id: BOB, name: "Bob Field" },
    }),
  ],
  next_cursor: null,
};

const col = (c: Partial<ReportColumn> & Pick<ReportColumn, "field" | "kind" | "type">) =>
  ({
    label: c.field,
    grain: null,
    agg: null,
    currency: null,
    options: null,
    hidden: false,
    ...c,
  }) as ReportColumn;
const choices = (field: string, type: ReportColumn["type"], values: string[], labels = {}) =>
  ({
    columns: [
      col({ field, kind: "dimension", type }),
      col({ field: "sys.photos", kind: "metric", type: "integer" }),
    ],
    rows: values.map((v) => [v, 1]),
    labels,
    truncated: false,
    next_cursor: null,
  }) satisfies ReportResult;

const FIELDS = {
  currency: null,
  fields: [
    { id: "q.shelf_before", label: "Shelf before", type: "photo", archived: false },
    { id: "q.old_shelf", label: "Old shelf", type: "photo", archived: true },
    { id: "q.on_shelf", label: "On shelf?", type: "boolean", archived: false },
    { id: "sys.photos", label: "Photos", type: "integer", archived: false },
  ].map((f) => ({
    ...f,
    dimension: true,
    metric: false,
    aggs: [],
    per_product: false,
    options: null,
  })),
};

interface Run {
  definition: { rows: string[] };
}

function server(page: (url: URL) => Response = feedPages) {
  return new FakeServer()
    .on(`GET ${P}`, () => json(200, PROJECT))
    .on(`GET ${P}/reports`, () => json(200, [PHOTOS]))
    .on(`GET ${P}/report-fields`, () => json(200, FIELDS))
    .on(`GET ${P}/photo-report`, (r) => page(new URL(r.url)))
    .on(`GET ${P}/visits/${V1}`, () => refused(404, "No such visit"))
    .on(`POST ${P}/report-runs`, async (r) => {
      const { definition } = (await r.json()) as Run;
      const field = definition.rows[0] ?? "";
      if (field === "sys.user")
        return json(
          200,
          choices(field, "user", [ANNA, BOB], { [ANNA]: "Anna Field", [BOB]: "Bob Field" }),
        );
      if (field === "sys.product")
        return json(200, choices(field, "product", [SKU], { [SKU]: "Cola 0.5" }));
      if (field === "sys.outlet")
        return json(200, choices(field, "outlet", [SHOP], { [SHOP]: "Shop 1" }));
      return json(200, choices(field, "text", ["Zabka"]));
    });
}

function feedPages(url: URL) {
  return json(200, url.searchParams.get("cursor") === "c1" ? SECOND : FIRST);
}

async function open(fake: FakeServer, path = PATH, who: SessionUser = projectAdmin()) {
  const body = sessionBody(who);
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api: Api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({ initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

/** Query strings of the feed requests, without the cursor and the limit. */
function feedQueries(fake: FakeServer): Record<string, string>[] {
  return fake.requests
    .filter((r) => new URL(r.url).pathname === `${P}/photo-report`)
    .map((r) => Object.fromEntries(new URL(r.url).searchParams));
}

const days = (from: string, to: string) =>
  (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;

describe("the feed", () => {
  test("photos by visit with their cards; the next page continues the visit", async () => {
    const fake = server();
    await open(fake);
    const first = await screen.findByRole("region", { name: "Visit at Shop 1 on 20 Oct 2026" });
    expect(first.textContent).toContain("Shop 1 · Zabka · Main St 1");
    expect(first.textContent).toContain("20 Oct 2026, 09:00 · Anna Field");
    expect(within(first).getByRole("img", { name: "Shelf before" }).getAttribute("src")).toBe(
      BEFORE.thumb_url,
    );
    // The default period of the report — the last 7 days in the project's «today».
    const [query] = feedQueries(fake);
    expect(query).toMatchObject({ limit: "60" });
    expect(days(query?.from ?? "", query?.to ?? "")).toBe(6);

    await userEvent.click(screen.getByRole("button", { name: "Load more photos" }));
    // «Before» and «after» of one visit side by side, in one group.
    await waitFor(() =>
      expect(
        within(first)
          .getAllByRole("img")
          .map((i) => i.getAttribute("alt")),
      ).toEqual(["Shelf before", "Shelf after · Cola 0.5"]),
    );
    expect(feedQueries(fake)[1]).toMatchObject({ cursor: "c1" });
    const after = within(first).getByRole("figure", { name: "Photo Shelf after · Cola 0.5" });
    expect(after.textContent).toContain("From gallery, taken 20 Oct 2026, 09:15");
    expect(after.textContent).toContain("Old photo");

    const second = screen.getByRole("region", { name: "Visit at Shop 1 on 19 Oct 2026" });
    expect(second.textContent).toContain("19 Oct 2026, 10:00 · Bob Field");
    expect(second.textContent).toContain("Cancelled");
    const task = within(second).getByRole("figure", { name: "Photo Task photo" });
    expect(task.textContent).toContain("No preview");
    const deleted = within(second).getByRole("figure", { name: "Photo Fridge" });
    expect(deleted.textContent).toContain("Deleted by retention policy, 15 Jan 2027");
    expect(within(deleted).queryByRole("img")).toBeNull();
    expect(screen.queryByRole("button", { name: "Load more photos" })).toBeNull();
  });

  test("scrolling to the end of the feed loads the next page by itself", async () => {
    const observed: Element[] = [];
    let disconnected = 0;
    class Observer {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(target: Element) {
        observed.push(target);
        // The end of the feed is on the screen at once.
        this.callback(
          [{ isIntersecting: true, target } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        );
      }
      disconnect() {
        disconnected += 1;
      }
    }
    vi.stubGlobal("IntersectionObserver", Observer);
    try {
      const fake = server();
      await open(fake);
      expect(await screen.findByRole("img", { name: "Shelf after · Cola 0.5" })).toBeTruthy();
      expect(feedQueries(fake).map((q) => q.cursor ?? null)).toEqual([null, "c1"]);
      expect(observed.length).toBeGreaterThan(0);
      // The last page: nothing more to watch.
      await waitFor(() => expect(disconnected).toBeGreaterThan(0));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("a failed next page is not asked again by itself; the button retries", async () => {
    class Observer {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(target: Element) {
        this.callback(
          [{ isIntersecting: true, target } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        );
      }
      disconnect() {}
    }
    vi.stubGlobal("IntersectionObserver", Observer);
    try {
      let fail = true;
      const fake = server((url) =>
        url.searchParams.get("cursor") !== "c1"
          ? json(200, FIRST)
          : fail
            ? refused(500, "Server error")
            : json(200, SECOND),
      );
      await open(fake);
      expect((await screen.findByRole("alert")).textContent).toBe("Could not load more photos.");
      // Give a loop the time it would need to ask again.
      await new Promise((resolve) => setTimeout(resolve, 100));
      const next = () => feedQueries(fake).filter((q) => q.cursor === "c1").length;
      expect(next()).toBe(1);
      fail = false;
      await userEvent.click(screen.getByRole("button", { name: "Load more photos" }));
      expect(await screen.findByRole("img", { name: "Shelf after · Cola 0.5" })).toBeTruthy();
      expect(next()).toBe(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("«Download photos» exports the feed's filters to a ZIP", async () => {
    const fake = server().on(`POST ${P}/exports`, () =>
      refused(422, "No photos for these filters"),
    );
    await open(fake, `${PATH}?outlet=${SHOP}&period=custom&from=2026-10-01&to=2026-10-31`);
    await userEvent.click(await screen.findByRole("button", { name: "Download photos" }));
    expect((await screen.findByRole("alert")).textContent).toBe("No photos for these filters");
    const sent = fake.requests.filter((r) => r.method === "POST" && r.url.endsWith(`${P}/exports`));
    expect(await sent[0]?.json()).toEqual({
      kind: "zip",
      from: "2026-10-01",
      to: "2026-10-31",
      outlet_id: SHOP,
    });
  });

  test("no photos", async () => {
    await open(server(() => json(200, { visits: [], next_cursor: null })));
    expect(await screen.findByText("No photos for these filters.")).toBeTruthy();
  });

  test("an error of the feed", async () => {
    await open(server(() => refused(403, "Forbidden")));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Could not load the photos: Forbidden",
    );
  });
});

describe("filters", () => {
  test("employee, question and SKU go to the URL and to the query; reset drops them", async () => {
    const fake = server();
    const history = await open(fake);
    await screen.findByRole("region", { name: "Visit at Shop 1 on 20 Oct 2026" });
    // No region and no supervisor: the feed API does not filter by them.
    expect(screen.queryByLabelText("Region")).toBeNull();
    expect(screen.queryByLabelText("Supervisor")).toBeNull();

    const employee = screen.getByLabelText("Employee");
    await waitFor(() =>
      expect(within(employee).getByRole("option", { name: "Bob Field" })).toBeTruthy(),
    );
    await userEvent.selectOptions(employee, "Bob Field");
    const question = screen.getByLabelText("Question");
    // Photo questions only; one no longer in the template is marked.
    expect(
      within(question)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["All", "Shelf before", "Old shelf (not in the template)"]);
    await userEvent.selectOptions(question, "Shelf before");
    const sku = screen.getByLabelText("SKU");
    await waitFor(() => expect(within(sku).getByRole("option", { name: "Cola 0.5" })).toBeTruthy());
    await userEvent.selectOptions(sku, "Cola 0.5");

    await waitFor(() =>
      expect(Object.fromEntries(new URLSearchParams(history.location.search))).toEqual({
        user: BOB,
        question: "shelf_before",
        product: SKU,
      }),
    );
    await waitFor(() =>
      expect(feedQueries(fake).at(-1)).toMatchObject({
        user_id: BOB,
        question_key: "shelf_before",
        product_id: SKU,
      }),
    );

    await userEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    await waitFor(() => expect(history.location.search).toBe(""));
  });

  test("a link with the outlet and custom dates (Promo) opens the feed with them", async () => {
    const fake = server();
    await open(fake, `${PATH}?outlet=${SHOP}&period=custom&from=2026-10-01&to=2026-10-31`);
    await screen.findByRole("region", { name: "Visit at Shop 1 on 20 Oct 2026" });
    expect(feedQueries(fake)[0]).toMatchObject({
      from: "2026-10-01",
      to: "2026-10-31",
      outlet_id: SHOP,
    });
    expect((screen.getByLabelText("From") as HTMLInputElement).value).toBe("2026-10-01");
    // The choices of a filter count photos of the same days as the feed.
    const runs = await Promise.all(
      fake.requests
        .filter((r) => new URL(r.url).pathname === `${P}/report-runs`)
        .map(
          async (r) =>
            (await r.clone().json()) as { definition: { metrics: unknown }; period: unknown },
        ),
    );
    expect(runs.length).toBeGreaterThan(0);
    for (const r of runs) expect(r.period).toEqual({ from: "2026-10-01", to: "2026-10-31" });
    expect(
      runs.every((r) => JSON.stringify(r.definition.metrics) === '[{"field":"sys.photos"}]'),
    ).toBe(true);
  });
});

describe("the full-size photo", () => {
  test("opens over the feed, goes to the next photo, closes; the visit opens from it", async () => {
    const history = await open(server());
    await userEvent.click(await screen.findByRole("button", { name: "Load more photos" }));
    await screen.findByRole("img", { name: "Shelf after · Cola 0.5" });

    await userEvent.click(screen.getByRole("button", { name: "Open photo Shelf before" }));
    let dialog = screen.getByRole("dialog", { name: "Shelf before" });
    expect(within(dialog).getByRole("img").getAttribute("src")).toBe(BEFORE.url);
    expect(dialog.textContent).toContain("Anna Field");
    expect(
      within(dialog).getByRole("link", { name: "Open original in a new tab" }).getAttribute("href"),
    ).toBe(BEFORE.url);
    expect(
      (within(dialog).getByRole("button", { name: "← Previous" }) as HTMLButtonElement).disabled,
    ).toBe(true);

    await userEvent.click(within(dialog).getByRole("button", { name: "Next →" }));
    dialog = screen.getByRole("dialog", { name: "Shelf after · Cola 0.5" });
    expect(dialog.textContent).toContain("Cola 0.5");
    await userEvent.keyboard("{ArrowRight}");
    dialog = screen.getByRole("dialog", { name: "Task photo" });
    // A photo without a thumbnail shows its original.
    expect(within(dialog).getByRole("img").getAttribute("src")).toBe(TASK.url);
    await userEvent.keyboard("{ArrowLeft}");
    expect(screen.getByRole("dialog", { name: "Shelf after · Cola 0.5" })).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Open photo Shelf before" }));
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Open photo Shelf before" }));
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("link", { name: "Open visit" }),
    );
    await waitFor(() =>
      expect(history.location.pathname).toBe(`/projects/${IDS.project}/visits/${V1}`),
    );
  });

  test("«Next» on the last loaded photo loads the next page; focus returns to the photo", async () => {
    const fake = server();
    await open(fake);
    const thumb = await screen.findByRole("button", { name: "Open photo Shelf before" });
    await userEvent.click(thumb);
    // Alt+Right is the browser's «forward», not the next photo.
    await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
    expect(screen.getByRole("dialog", { name: "Shelf before" })).toBeTruthy();
    expect(feedQueries(fake)).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Next →" }));
    expect(await screen.findByRole("dialog", { name: "Shelf after · Cola 0.5" })).toBeTruthy();
    expect(feedQueries(fake)[1]).toMatchObject({ cursor: "c1" });
    // Tab stays in the window.
    const dialog = screen.getByRole("dialog");
    for (let i = 0; i < 6; i++) {
      await userEvent.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await userEvent.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(document.activeElement).toBe(thumb);
  });

  test("a supervisor opens visits too", async () => {
    const supervisor = user({
      memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "supervisor" }],
    });
    await open(server(), PATH, supervisor);
    const first = await screen.findByRole("region", { name: "Visit at Shop 1 on 20 Oct 2026" });
    expect(within(first).getByRole("link", { name: "Open visit" })).toBeTruthy();
  });

  test("an observer of a project hiding names: no Employee filter, user_id not asked (S5-9)", async () => {
    const observer = user({
      memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "observer" }],
    });
    const fake = server().on(`GET ${P}`, () => json(200, { ...PROJECT, hide_staff_names: true }));
    await open(fake, `${PATH}?user=${ANNA}`, observer);
    await screen.findByRole("region", { name: "Visit at Shop 1 on 20 Oct 2026" });
    expect(screen.getByLabelText("SKU")).toBeTruthy();
    expect(screen.queryByLabelText("Employee")).toBeNull();
    expect(feedQueries(fake).every((q) => q.user_id === undefined)).toBe(true);
  });
});
