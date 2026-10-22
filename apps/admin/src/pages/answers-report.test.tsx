// The report «Answers» (task 7.13, ADR-0087, S7-10) on a fake API: a row per answer with the value
// as in the visit card, photos linking to the visit, the question filter, pages of 500, Excel.
import type { components } from "@sfa/api-client";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { App } from "@/app";
import type { Api } from "@/lib/api";
import type { SessionUser } from "@/lib/session";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  projectAdmin,
  sessionBody,
  user,
} from "@/testing/fake-api";

type ReportListEntry = components["schemas"]["ReportListEntry"];
type ReportResult = components["schemas"]["ReportResult"];
type ReportColumn = components["schemas"]["ReportColumn"];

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

const ANSWERS: ReportListEntry = {
  id: "0b000000-0000-4000-8000-000000000008",
  template_key: "answers",
  title: "Answers",
  visible_to_client: true,
  missing_params: [],
  views: [
    {
      schema_version: 1,
      title: "Answers",
      view: "answers",
      filters: { field: "sys.date", op: "between", value: { relative: "last_7_days" } },
    },
  ],
};

const ANNA = "0c000000-0000-4000-8000-000000000005";
const SHOP = "0d000000-0000-4000-8000-000000000001";
const COLA = "0e000000-0000-4000-8000-000000000001";
const VISIT = "1a000000-0000-4000-8000-000000000001";

const col = (c: Partial<ReportColumn> & Pick<ReportColumn, "field" | "type" | "label">) =>
  ({
    kind: "dimension",
    grain: null,
    agg: null,
    currency: null,
    options: null,
    hidden: false,
    ...c,
  }) as ReportColumn;

const COLUMNS = (staff: "user" | "text" = "user") => [
  col({ field: "sys.date", label: "Date", type: "date", grain: "day" }),
  col({ field: "sys.outlet", label: "Outlet", type: "outlet" }),
  col({ field: "attr.outlet.chain", label: "Chain", type: "text" }),
  col({ field: "attr.outlet.region", label: "Region", type: "text" }),
  col({ field: "sys.user", label: "Staff member", type: staff }),
  col({
    field: "sys.question",
    label: "Question",
    type: "question",
    options: { on_shelf: "On shelf?", shelf_price: "Shelf price", shelf_photo: "Shelf photo" },
  }),
  col({ field: "sys.product", label: "SKU", type: "product" }),
  col({ field: "answer.value", label: "Value", type: "answer", currency: "PLN" }),
  col({ field: "answer.type", label: "Type", type: "text", hidden: true }),
  col({ field: "answer.visit", label: "Visit", type: "text", hidden: true }),
];

const row = (question: string, product: string | null, value: string, type: string) => [
  "2026-10-14",
  SHOP,
  "Zabka",
  "North",
  ANNA,
  question,
  product,
  value,
  type,
  VISIT,
];

const page = (rows: ReportResult["rows"], next: string | null): ReportResult => ({
  columns: COLUMNS(),
  rows,
  labels: { [SHOP]: "Shop One", [ANNA]: "Anna Field", [COLA]: "Cola 0.5" },
  truncated: next !== null,
  next_cursor: next,
});

const FIRST = page(
  [
    row("on_shelf", COLA, "true", "boolean"),
    row("shelf_price", COLA, "5.50", "money"),
    row("shelf_photo", null, "2", "photo"),
  ],
  "cursor-1",
);
const SECOND = page([row("on_shelf", COLA, "false", "boolean")], null);

interface RunBody {
  view?: number;
  period?: unknown;
  filters?: unknown;
  cursor?: string;
  definition?: { rows: string[] };
}

function server(
  answers: (body: RunBody) => Response = (b) => json(200, b.cursor ? SECOND : FIRST),
) {
  return new FakeServer()
    .on(`GET ${P}`, () => json(200, PROJECT))
    .on(`GET ${API}/tenants/${IDS.tenant}/projects`, () => json(200, [PROJECT]))
    .on(`GET ${P}/reports`, () => json(200, [ANSWERS]))
    .on(`GET ${P}/report-fields`, () =>
      json(200, {
        currency: "PLN",
        fields: [
          {
            id: "q.on_shelf",
            label: "On shelf?",
            type: "boolean",
            dimension: true,
            metric: true,
            aggs: ["count"],
            per_product: true,
            archived: false,
            options: null,
          },
          {
            id: "q.old_question",
            label: "Old question",
            type: "text",
            dimension: false,
            metric: true,
            aggs: ["count"],
            per_product: false,
            archived: true,
            options: null,
          },
        ],
      }),
    )
    .on(`POST ${P}/report-runs`, () =>
      json(200, { columns: [], rows: [], labels: {}, truncated: false, next_cursor: null }),
    )
    .on(`POST ${P}/reports/${ANSWERS.id}/run`, async (r) => answers((await r.json()) as RunBody));
}

async function open(fake: FakeServer, search = "", who: SessionUser = projectAdmin()) {
  const body = sessionBody(who);
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api: Api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({
    initialEntries: [`/projects/${IDS.project}/reports/${ANSWERS.id}${search}`],
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

async function runs(fake: FakeServer): Promise<RunBody[]> {
  const out: RunBody[] = [];
  for (const r of fake.requests) {
    if (`${r.method} ${new URL(r.url).pathname}` === `POST ${P}/reports/${ANSWERS.id}/run`)
      out.push((await r.clone().json()) as RunBody);
  }
  return out;
}

const observer = () =>
  user({ memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "observer" }] });

describe("«Answers» (S7-10)", () => {
  test("a row per answer: names, the question label, values as in the visit card", async () => {
    await open(server());
    // The first test of the file loads the report screen and AG Grid cold: on a busy CI runner that
    // takes longer than the default second.
    const table = await screen.findByRole("region", { name: "Answers: table" }, { timeout: 5000 });
    expect(await within(table).findByText("On shelf?")).toBeTruthy();
    expect(within(table).getAllByText("Shop One").length).toBeGreaterThan(0);
    expect(within(table).getAllByText("Anna Field").length).toBeGreaterThan(0);
    expect(within(table).getByText("Yes")).toBeTruthy();
    expect(within(table).getByText("5.50 PLN")).toBeTruthy();
    // A photo question: «2 photos» opens the visit.
    const link = within(table).getByRole("link", { name: "2 photos: open the visit" });
    expect(link.getAttribute("href")).toBe(`/projects/${IDS.project}/visits/${VISIT}`);
    // Hidden data of the row is not a column.
    expect(within(table).queryByText("Type")).toBeNull();
    expect(within(table).queryByText(VISIT)).toBeNull();
    expect(screen.getByText("3 rows, more below")).toBeTruthy();
  });

  test("more rows load page by page with the cursor of the last", async () => {
    const fake = server();
    await open(fake);
    await screen.findByRole("region", { name: "Answers: table" });
    await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
    await screen.findByText("4 rows");
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
    const sent = await runs(fake);
    expect(sent.map((b) => b.cursor)).toEqual([undefined, "cursor-1"]);
  });

  test("the question and other filters go to the run; the custom period is up to 93 days", async () => {
    const fake = server();
    const history = await open(fake);
    await screen.findByRole("region", { name: "Answers: table" });
    const question = screen.getByLabelText("Question");
    await within(question).findByRole("option", { name: "Old question (not in the template)" });
    await userEvent.selectOptions(question, "on_shelf");
    await waitFor(() =>
      expect(new URLSearchParams(history.location.search).get("question")).toBe("on_shelf"),
    );
    await waitFor(async () =>
      expect(await runs(fake)).toContainEqual({
        view: 0,
        filters: { field: "sys.question", op: "eq", value: "on_shelf" },
      }),
    );
    // No supervisor filter on this report (В8).
    expect(screen.queryByLabelText("Supervisor")).toBeNull();
    expect(screen.getByLabelText("Employee")).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText("Period"), "custom");
    expect(await screen.findByText("Up to 93 days")).toBeTruthy();
    const from = screen.getByLabelText("From") as HTMLInputElement;
    const to = screen.getByLabelText("To") as HTMLInputElement;
    // The date inputs keep the two ends at most 93 days apart.
    expect(to.max).not.toBe("");
    expect(from.min).not.toBe("");
  });

  test("a period over 93 days from a link: the refusal of the API is shown", async () => {
    const fake = server(() =>
      json(400, {
        statusCode: 400,
        error: "Bad Request",
        message: "filters: Answers: the period is up to 93 days",
      }),
    );
    await open(fake, "?period=custom&from=2026-01-01&to=2026-10-15");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("up to 93 days");
  });

  test("Excel exports the answers with the screen's filters", async () => {
    const fake = server().on(`POST ${P}/exports`, () =>
      json(202, {
        id: "0e100000-0000-4000-8000-000000000001",
        kind: "excel",
        status: "queued",
        title: "Answers 2026-10-15",
        file_name: "Answers 2026-10-15.xlsx",
        done: 0,
        total: null,
        size_bytes: null,
        error: null,
        created_at: "2026-10-15T10:00:00.000Z",
        finished_at: null,
        expires_at: "2026-10-22T10:00:00.000Z",
        downloaded: false,
      }),
    );
    fake.on(`GET ${P}/exports`, () => json(200, []));
    await open(fake, "?question=on_shelf");
    await screen.findByRole("region", { name: "Answers: table" });
    await userEvent.click(screen.getByRole("button", { name: "Excel" }));
    await waitFor(() => expect(fake.calls()).toContain(`POST ${P}/exports`));
    const request = fake.requests.find(
      (r) => r.method === "POST" && new URL(r.url).pathname === `${P}/exports`,
    );
    expect(await request?.clone().json()).toEqual({
      kind: "excel",
      report_id: ANSWERS.id,
      filters: { field: "sys.question", op: "eq", value: "on_shelf" },
    });
  });

  test("the observer of a project hiding names: «Staff member», no employee filter", async () => {
    const hidden = {
      ...FIRST,
      columns: COLUMNS("text"),
      rows: [
        row("on_shelf", COLA, "true", "boolean").map((v, i) => (i === 4 ? "Staff member" : v)),
      ],
    };
    const fake = server(() => json(200, hidden)).on(`GET ${P}`, () =>
      json(200, { ...PROJECT, hide_staff_names: true }),
    );
    await open(fake, "", observer());
    const table = await screen.findByRole("region", { name: "Answers: table" });
    expect(
      await within(table).findByText("Staff member", {
        selector: "[role=gridcell] *, [role=gridcell]",
      }),
    ).toBeTruthy();
    expect(screen.queryByLabelText("Employee")).toBeNull();
  });
});
