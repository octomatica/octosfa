// Refused uploads of a project (task 4.5, ADR-0040 п. 9) on a fake API.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { App } from "@/app";
import type { Api } from "@/lib/api";
import { detailsText, outletText, reasonText, type VisitRejection } from "@/lib/rejections";
import type { SessionUser } from "@/lib/session";
import { FakeServer, fakeApi, IDS, json, refused, sessionBody, user } from "@/testing/fake-api";

const API = "/api/admin/v1";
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
const VISIT_ID = "0e000000-0000-4000-8000-000000000001";

const rejection = (n: number, overrides: Partial<VisitRejection> = {}): VisitRejection => ({
  id: `0e100000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  visit_id: `0e000000-0000-4000-8000-${String(100 + n).padStart(12, "0")}`,
  visit_accepted: false,
  author: ANNA,
  outlet_id: "0d000000-0000-4000-8000-000000000001",
  outlet: { id: "0d000000-0000-4000-8000-000000000001", external_code: "SHOP-1", name: "Shop 1" },
  revision: 1,
  http_status: 422,
  code: "outlet_not_assigned",
  errors: null,
  message: null,
  device_time: "2026-10-17T07:59:00.000Z",
  received_at: "2026-10-17T08:00:00.000Z",
  ...overrides,
});

const LIST = `GET ${API}/projects/${IDS.project}/visit-rejections`;

function server(rows: VisitRejection[], nextCursor: string | null = null) {
  return new FakeServer()
    .on(`GET ${API}/projects/${IDS.project}`, () => json(200, PROJECT))
    .on(LIST, () => json(200, { rejections: rows, next_cursor: nextCursor }))
    .on(`GET ${API}/projects/${IDS.project}/visit-authors`, () => json(200, [ANNA, BOB]));
}

const supervisor = () =>
  user({ memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "supervisor" }] });

async function open(fake: FakeServer, who: SessionUser = supervisor()) {
  const body = sessionBody(who);
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api: Api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({
    initialEntries: [`/projects/${IDS.project}/rejections`],
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

const listRequests = (fake: FakeServer) =>
  fake.requests
    .filter((r) => `${r.method} ${new URL(r.url).pathname}` === LIST)
    .map((r) => new URL(r.url).searchParams);

describe("rejected uploads page", () => {
  test("rows: time in the project's zone, employee, outlet, reason, details, visit", async () => {
    await open(
      server([
        rejection(1, {
          visit_id: VISIT_ID,
          visit_accepted: true,
          revision: 2,
          code: "invalid_answers",
          errors: [{ key: "planogram_ok", code: "required" }],
        }),
        rejection(2, {
          author: BOB,
          outlet: null,
          outlet_id: "0d000000-0000-4000-8000-0000000000ff",
          code: "unknown_outlet",
        }),
      ]),
    );
    expect(
      await screen.findByRole("heading", { name: "Rejected uploads: Demo Merch" }),
    ).toBeTruthy();
    const table = await screen.findByRole("region", { name: "Rejected uploads" });
    // 08:00Z is 10:00 in Warsaw (CEST).
    expect(within(table).getAllByText("17 Oct 2026, 10:00")).toHaveLength(2);
    expect(within(table).getByText("Bob Field")).toBeTruthy();
    expect(within(table).getByText("SHOP-1 · Shop 1")).toBeTruthy();
    expect(within(table).getByText("Answers do not pass the checks of the template")).toBeTruthy();
    expect(within(table).getByText("planogram_ok: required")).toBeTruthy();
    expect(
      within(table).getByText("Unknown outlet 0d000000-0000-4000-8000-0000000000ff"),
    ).toBeTruthy();
    expect(within(table).getByText("Not accepted")).toBeTruthy();
    expect(screen.getByText("2 rejected uploads")).toBeTruthy();
  });

  test("an accepted visit opens its card", async () => {
    const fake = server([rejection(1, { visit_id: VISIT_ID, visit_accepted: true })]).on(
      `GET ${API}/projects/${IDS.project}/visits/${VISIT_ID}`,
      () => refused(404, "Not found"),
    );
    const history = await open(fake);
    await userEvent.click(await screen.findByRole("link", { name: "Open visit" }));
    await waitFor(() =>
      expect(history.location.pathname).toBe(`/projects/${IDS.project}/visits/${VISIT_ID}`),
    );
  });

  test("the employee filter goes to the API; more pages load by the cursor", async () => {
    const fake = server([rejection(1)], "next-page");
    await open(fake);
    await screen.findByRole("region", { name: "Rejected uploads" });
    expect(screen.getByText("1 rejected upload shown")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    await waitFor(() => expect(listRequests(fake).at(-1)?.get("cursor")).toBe("next-page"));
    await userEvent.selectOptions(screen.getByLabelText("Employee"), BOB.id);
    await waitFor(() => {
      const last = listRequests(fake).at(-1);
      expect(last?.get("user_id")).toBe(BOB.id);
      expect(last?.has("cursor")).toBe(false);
    });
  });

  test("an empty journal says so", async () => {
    await open(server([]));
    expect(await screen.findByText("No rejected uploads.")).toBeTruthy();
  });

  test("a refused journal says why", async () => {
    const message =
      "Only Platform admin, the Project admin and supervisors see the visits of the project";
    await open(server([]).on(LIST, () => refused(403, message)));
    expect(await screen.findByText(`Could not load: ${message}`)).toBeTruthy();
  });
});

describe("rejection texts", () => {
  test("reason by code; an unknown code as it is", () => {
    expect(reasonText("bad_request")).toBe("Upload is not readable (app error)");
    expect(reasonText("something_new")).toBe("something_new");
    // Task results (ADR-0055, labels — task 4.9).
    expect(reasonText("unknown_task")).toBe(
      "Task is not in the project or not the employee's at this outlet",
    );
    expect(reasonText("invalid_task_results")).toBe(
      "Task results do not pass the checks (photos, duplicates)",
    );
  });

  test("details: answer errors with SKU, a message, or nothing", () => {
    expect(
      detailsText({
        errors: [
          { key: "price", product: "SKU-9", code: "invalid_value" },
          { key: "photo", code: "too_few" },
        ],
        message: null,
      }),
    ).toBe("price (SKU SKU-9): invalid_value; photo: too_few");
    expect(detailsText({ errors: null, message: "body/started_at Invalid" })).toBe(
      "body/started_at Invalid",
    );
    expect(detailsText({ errors: [], message: null })).toBe("");
  });

  test("outlet: known, unknown by id, none", () => {
    expect(outletText({ outlet: null, outlet_id: null })).toBe("—");
  });
});
