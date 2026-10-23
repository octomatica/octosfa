// Exports in the admin app (task 5.9, ADR-0076, В3): the window of an export — progress, ready
// with «Download», failure — and «Exports» of the header with its badge, on a fake API.
import type { components } from "@sfa/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, test, vi } from "vitest";
import { ExcelIcon, PhotosDownloadIcon } from "@/components/icons";
import type { Api } from "@/lib/api";
import { ApiContext } from "@/lib/api-context";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  projectAdmin,
  refused,
  sessionBody,
} from "@/testing/fake-api";
import { ExportButton, ExportDialog, ExportsMenu } from "./exports";

type ReportExport = components["schemas"]["ReportExport"];

const API = "/api/admin/v1";
const P = `${API}/projects/${IDS.project}`;
const E1 = "0e100000-0000-4000-8000-000000000001";
const E2 = "0e100000-0000-4000-8000-000000000002";
const E3 = "0e100000-0000-4000-8000-000000000003";

const exp = (over: Partial<ReportExport> = {}): ReportExport => ({
  id: E1,
  kind: "excel",
  status: "running",
  title: "Plan completion 2026-10-22",
  file_name: "Plan completion 2026-10-22.xlsx",
  done: 1200,
  total: null,
  progress: null,
  size_bytes: null,
  error: null,
  created_at: "2026-10-22T08:00:00.000Z",
  finished_at: null,
  expires_at: "2026-10-29T08:00:00.000Z",
  downloaded: false,
  ...over,
});

const LINK = {
  url: "https://b2.example.test/exports/x.xlsx?sig",
  expires_at: "2026-10-23T08:00:00Z",
};

async function mount(fake: FakeServer, ui: ReactNode) {
  const body = sessionBody(projectAdmin());
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api: Api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <ApiContext.Provider value={api}>
      <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
    </ApiContext.Provider>,
  );
}

describe("the window of an export", () => {
  test("progress while it is prepared, then «Download» gives the link to the browser", async () => {
    let state = exp({ status: "queued", done: 0 });
    const download = vi.fn();
    const fake = new FakeServer()
      .on(`POST ${P}/exports`, () => json(202, state))
      .on(`GET ${P}/exports/${E1}`, () => json(200, state))
      .on(`POST ${P}/exports/${E1}/download`, () => json(200, LINK));
    await mount(
      fake,
      <ExportButton
        projectId={IDS.project}
        label="Excel"
        icon={ExcelIcon}
        request={() => ({ kind: "excel", report_id: E2 })}
        download={download}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Excel" }));
    const dialog = await screen.findByRole("dialog", { name: "Preparing the file…" });
    expect(within(dialog).getByText("Plan completion 2026-10-22.xlsx")).toBeTruthy();
    expect(within(dialog).getByText("Waiting to start…")).toBeTruthy();
    const sent = fake.requests.find((r) => r.url.endsWith(`${P}/exports`));
    expect(await sent?.json()).toEqual({ kind: "excel", report_id: E2 });

    state = exp({ kind: "zip", done: 40, total: 120, progress: 33 });
    await waitFor(() => expect(within(dialog).getByText("40 of 120 photos")).toBeTruthy(), {
      timeout: 3000,
    });
    expect(within(dialog).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("33");
    expect(within(dialog).queryByRole("button", { name: "Download" })).toBeNull();

    state = exp({ status: "done", done: 3, size_bytes: 1_300_000, progress: 100 });
    expect(
      await screen.findByRole("dialog", { name: "The file is ready" }, { timeout: 3000 }),
    ).toBeTruthy();
    expect(screen.getByText("Ready · 1.2 MB")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Download" }));
    await waitFor(() => expect(download).toHaveBeenCalledWith(LINK.url));

    // The window closes; the export stays in «Exports».
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  }, 10_000);

  test("a failed export says why; Escape closes the window", async () => {
    const onClose = vi.fn();
    const fake = new FakeServer().on(`GET ${P}/exports/${E1}`, () =>
      json(200, exp({ status: "failed", error: "too_many_rows" })),
    );
    await mount(fake, <ExportDialog projectId={IDS.project} exportId={E1} onClose={onClose} />);
    expect(
      await screen.findByRole("dialog", { name: "The file could not be prepared" }),
    ).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(
      "The report has more than 1,000,000 rows. Narrow the period and try again.",
    );
    expect(screen.queryByRole("button", { name: "Download" })).toBeNull();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });

  test("a refused start is shown next to the button, no window opens", async () => {
    const fake = new FakeServer().on(`POST ${P}/exports`, () =>
      refused(422, "No photos for these filters"),
    );
    await mount(
      fake,
      <ExportButton
        projectId={IDS.project}
        label="Download photos"
        icon={PhotosDownloadIcon}
        request={() => ({ kind: "zip", from: "2026-10-01", to: "2026-10-07" })}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Download photos" }));
    expect((await screen.findByRole("alert")).textContent).toBe("No photos for these filters");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("an export that cannot be read shows the error", async () => {
    const fake = new FakeServer().on(`GET ${P}/exports/${E1}`, () => refused(404, "Not found"));
    await mount(fake, <ExportDialog projectId={IDS.project} exportId={E1} onClose={() => {}} />);
    expect((await screen.findByRole("alert")).textContent).toBe("Not found");
    // A refused status is not asked again every second.
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(fake.calls().filter((c) => c === `GET ${P}/exports/${E1}`)).toHaveLength(1);
  });
});

describe("«Exports» of the header", () => {
  test("the badge counts ready files not yet downloaded; the list of 7 days downloads", async () => {
    const download = vi.fn();
    let list = [
      exp({ id: E1, status: "done", size_bytes: 2048, done: 10 }),
      exp({
        id: E2,
        kind: "zip",
        status: "done",
        file_name: "Photos 2026-10-01–2026-10-07.zip",
        downloaded: true,
        size_bytes: 500,
      }),
      exp({ id: E3, status: "failed", error: "too_heavy", file_name: "Heavy.xlsx" }),
    ];
    const fake = new FakeServer()
      .on(`GET ${P}/exports`, () => json(200, list))
      .on(`POST ${P}/exports/${E1}/download`, () => {
        list = list.map((e) => (e.id === E1 ? { ...e, downloaded: true } : e));
        return json(200, LINK);
      });
    await mount(fake, <ExportsMenu projectId={IDS.project} download={download} />);
    const button = await screen.findByRole("button", { name: "Exports, 1 ready" });
    await userEvent.click(button);
    const panel = screen.getByRole("region", { name: "Exports" });
    const items = within(panel).getAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual([
      "Plan completion 2026-10-22.xlsxReady · 2.0 KBDownload",
      "Photos 2026-10-01–2026-10-07.zipReady · 500 BDownload",
      "Heavy.xlsxThe report took too long to prepare. Narrow the period or the filters and try again.",
    ]);
    await userEvent.click(
      within(items[0] as HTMLElement).getByRole("button", { name: "Download" }),
    );
    await waitFor(() => expect(download).toHaveBeenCalledWith(LINK.url));
    // Downloaded — the badge goes.
    expect(await screen.findByRole("button", { name: "Exports" })).toBeTruthy();
    // A click outside closes the list.
    await userEvent.click(document.body);
    expect(screen.queryByRole("region", { name: "Exports" })).toBeNull();
  });

  test("no exports yet", async () => {
    await mount(
      new FakeServer().on(`GET ${P}/exports`, () => json(200, [])),
      <ExportsMenu projectId={IDS.project} />,
    );
    await userEvent.click(await screen.findByRole("button", { name: "Exports" }));
    expect(await screen.findByText("No exports yet.")).toBeTruthy();
  });

  test("a list refused is said in the panel", async () => {
    await mount(
      new FakeServer().on(`GET ${P}/exports`, () => refused(403, "Forbidden")),
      <ExportsMenu projectId={IDS.project} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Exports" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Forbidden");
  });
});
