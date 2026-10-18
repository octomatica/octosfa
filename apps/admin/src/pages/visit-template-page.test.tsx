// Visit template screen (task 1.4): current version, history, upload with errors, export.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { App } from "@/app";
import type { Api } from "@/lib/api";
import type { SessionUser } from "@/lib/session";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  platformAdmin,
  projectAdmin,
  sessionBody,
  user,
} from "@/testing/fake-api";
import { describePath } from "./visit-template-page";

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
const V1 = { version: 1, published_at: "2026-10-15T08:00:00.000Z", published_by: IDS.user };
const V2 = { version: 2, published_at: "2026-10-16T09:30:00.000Z", published_by: IDS.user };
const BASE = `/api/admin/v1/projects/${IDS.project}`;
const DOCUMENT = {
  schema_version: 1,
  currency: "EUR",
  templates: [
    {
      key: "visit",
      title: "Visit",
      blocks: [
        {
          key: "checks",
          title: "Checks",
          repeat: { mode: "single" },
          questions: [{ key: "price", type: "money", label: "Price" }],
        },
      ],
    },
  ],
};

function server(versions = { current_version: 2, versions: [V2, V1] }) {
  return new FakeServer()
    .on(`GET ${BASE}`, () => json(200, PROJECT))
    .on(`GET ${BASE}/config-versions`, () => json(200, versions));
}

async function open(fake: FakeServer, who: SessionUser = projectAdmin()): Promise<Api> {
  const body = sessionBody(who);
  fake.on("POST /api/admin/v1/auth/login", () => json(200, body));
  const api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({ initialEntries: [`/projects/${IDS.project}/template`] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return api;
}

const file = (text: string) => new File([text], "template.json", { type: "application/json" });

async function upload(text: string) {
  await userEvent.upload(await screen.findByLabelText("Template file (JSON)"), file(text));
  await userEvent.click(screen.getByRole("button", { name: "Publish" }));
}

afterEach(() => vi.restoreAllMocks());

describe("Visit template page", () => {
  test("shows the current version and the history, newest first", async () => {
    await open(server());
    expect(await screen.findByText("Demo Merch · Visit template")).toBeTruthy();
    expect(await screen.findByText(/^Current version: 2, published/)).toBeTruthy();
    const rows = within(screen.getByRole("table", { name: "Versions" })).getAllByRole("row");
    expect(rows.slice(1).map((r) => r.textContent)).toEqual([
      expect.stringContaining("2 (current)"),
      expect.stringMatching(/^1[^(]/),
    ]);
  });

  test("nothing published yet", async () => {
    await open(server({ current_version: null, versions: [] } as never));
    expect(await screen.findByText("Nothing is published yet.")).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Versions" })).toBeNull();
  });

  test("a valid file is published and the list is reloaded", async () => {
    const fake = server().on(`POST ${BASE}/config-versions`, () =>
      json(201, { ...V2, version: 3 }),
    );
    await open(fake);
    await upload(JSON.stringify(DOCUMENT));
    expect(
      await screen.findByText("Published version 3. It is now the current version."),
    ).toBeTruthy();
    const post = fake.requests.find((r) => r.method === "POST" && r.url.endsWith("versions"));
    expect(await post?.json()).toEqual({ document: DOCUMENT });
    await waitFor(() =>
      expect(fake.calls().filter((c) => c === `GET ${BASE}/config-versions`)).toHaveLength(2),
    );
  });

  test("a refused file lists its errors with the place in the document", async () => {
    const fake = server().on(`POST ${BASE}/config-versions`, () =>
      json(422, {
        statusCode: 422,
        error: "Unprocessable Entity",
        message: "The document cannot be published",
        issues: [
          {
            path: "templates.0.blocks.0.questions.0.type",
            code: "unsupported",
            message: "Only boolean and photo questions can be published for now",
          },
        ],
      }),
    );
    await open(fake);
    await upload(JSON.stringify(DOCUMENT));
    const errors = await screen.findByRole("table", { name: "Errors" });
    expect(within(errors).getByText("visit › checks › price › type")).toBeTruthy();
    expect(within(errors).getByText("templates.0.blocks.0.questions.0.type")).toBeTruthy();
    expect(
      within(errors).getByText("Only boolean and photo questions can be published for now"),
    ).toBeTruthy();
    expect(
      screen.getByText("The file was not published; the current version is unchanged."),
    ).toBeTruthy();
  });

  test("a file that is not JSON or not an object is refused before any request", async () => {
    const fake = server();
    await open(fake);
    await upload("{ not json");
    expect(await screen.findByText(/^Not a JSON file:/)).toBeTruthy();
    await upload("[1, 2]");
    expect(await screen.findByText("The file must hold one JSON object")).toBeTruthy();
    expect(fake.calls()).not.toContain(`POST ${BASE}/config-versions`);
  });

  test("Publish without a file asks for one", async () => {
    await open(server());
    await userEvent.click(await screen.findByRole("button", { name: "Publish" }));
    expect(await screen.findByText("Choose a JSON file")).toBeTruthy();
  });

  test("another refusal shows its message", async () => {
    const fake = server().on(`POST ${BASE}/config-versions`, () =>
      json(403, { statusCode: 403, error: "Forbidden", message: "Only admins publish" }),
    );
    await open(fake);
    await upload(JSON.stringify(DOCUMENT));
    expect(await screen.findByText("Only admins publish")).toBeTruthy();
  });

  test("a version is downloaded as a JSON file", async () => {
    const createObjectURL = vi.fn(() => "blob:template");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const fake = server().on(`GET ${BASE}/config-versions/1`, () =>
      json(200, { ...V1, document: DOCUMENT }),
    );
    await open(fake);
    const buttons = await screen.findAllByRole("button", { name: "Download JSON" });
    await userEvent.click(buttons[1] as HTMLElement);
    await waitFor(() => expect(click).toHaveBeenCalled());
    const anchor = click.mock.contexts[0] as HTMLAnchorElement;
    expect(anchor.download).toBe("visit-template-v1.json");
    expect(anchor.href).toBe("blob:template");
    const blob = (createObjectURL.mock.calls[0] as unknown as [Blob])[0];
    expect(JSON.parse(await blob.text())).toEqual(DOCUMENT);
    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith("blob:template"), {
      timeout: 2_000,
    });
  });

  test("a failed download says so", async () => {
    await open(server());
    const buttons = await screen.findAllByRole("button", { name: "Download JSON" });
    await userEvent.click(buttons[0] as HTMLElement);
    expect(await screen.findByText("Not found")).toBeTruthy();
  });

  test("an observer sees the versions but cannot publish", async () => {
    const observer = user({
      memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "observer" }],
    });
    await open(server(), observer);
    expect(await screen.findByText(/^Current version: 2/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
  });

  test("Platform admin publishes and goes back to the client's projects", async () => {
    await open(server(), platformAdmin());
    expect(await screen.findByRole("button", { name: "Publish" })).toBeTruthy();
    const back = screen.getByRole("link", { name: "← Projects" });
    await waitFor(() => expect(back.getAttribute("href")).toBe(`/tenants/${IDS.tenant}`));
  });
});

describe("describePath", () => {
  test("names templates, blocks, questions and options by their keys", () => {
    expect(describePath(DOCUMENT, "templates.0.blocks.0.questions.0.type")).toBe(
      "visit › checks › price › type",
    );
    expect(describePath(DOCUMENT, "templates.0.blocks")).toBe("visit › blocks");
    expect(describePath(DOCUMENT, "currency")).toBe("currency");
    expect(describePath(DOCUMENT, "")).toBe("the document");
  });

  test("an element without a key is named by its position", () => {
    expect(describePath({ templates: [{}] }, "templates.0.title")).toBe("#1 › title");
    expect(describePath({}, "templates.0.title")).toBe("templates › 0 › title");
  });
});
