// Visit template screen (tasks 1.4, 2.8): current version, history, the draft — upload, publish
// with errors and the change summary, revert, conflicts — and export.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { App } from "@/app";
import { describePath } from "@/features/draft-outcome";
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
import { projectMenu } from "@/testing/project-menu";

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

const DRAFT = {
  document: DOCUMENT,
  revision: 3,
  saved_at: "2026-10-16T10:00:00.000Z",
  saved_by: IDS.user,
};

function server(versions = { current_version: 2, versions: [V2, V1] }, draft: object = DRAFT) {
  return new FakeServer()
    .on(`GET ${BASE}`, () => json(200, PROJECT))
    .on(`GET ${BASE}/config-versions`, () => json(200, versions))
    .on(`GET ${BASE}/config-draft`, () => json(200, draft));
}

const conflict = (draft: object) =>
  json(409, {
    statusCode: 409,
    error: "Conflict",
    message: "The draft was saved by someone else: load the current draft",
    code: "draft_conflict",
    draft,
  });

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
  await userEvent.click(screen.getByRole("button", { name: "Upload to draft" }));
}

const click = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));

const callsOf = (fake: FakeServer, call: string) => fake.calls().filter((c) => c === call);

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

  test("the draft: when it was saved; empty while nothing is published, no revert", async () => {
    await open(server());
    expect(await screen.findByText(/^Draft saved /)).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Revert changes" })).toBeTruthy();
    cleanup();

    await open(
      server({ current_version: null, versions: [] } as never, {
        document: null,
        revision: 0,
        saved_at: null,
        saved_by: null,
      }),
    );
    expect(await screen.findByText("The draft is empty.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.queryByRole("button", { name: "Revert changes" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Download draft" })).toBeNull();
  });

  test("not saved yet: the draft is the current version", async () => {
    await open(server(undefined, { ...DRAFT, revision: 0, saved_at: null, saved_by: null }));
    expect(await screen.findByText("The draft is the current version.")).toBeTruthy();
  });

  test("a file goes into the draft with the revision it was read with", async () => {
    const fake = server().on(`PUT ${BASE}/config-draft`, () =>
      json(200, { ...DRAFT, revision: 4 }),
    );
    await open(fake);
    await upload(JSON.stringify(DOCUMENT));
    expect(
      await screen.findByText(
        "The file is in the draft. Publish it to make it the current version.",
      ),
    ).toBeTruthy();
    const put = fake.requests.find((r) => r.method === "PUT");
    expect(await put?.json()).toEqual({ revision: 3, document: DOCUMENT });
    await waitFor(() => expect(callsOf(fake, `GET ${BASE}/config-draft`)).toHaveLength(2));
    expect(fake.calls()).not.toContain(`POST ${BASE}/config-draft/publish`);
  });

  test("Publish: the new version and the summary of changes; the list is reloaded", async () => {
    const fake = server().on(`POST ${BASE}/config-draft/publish`, () =>
      json(201, {
        ...V2,
        version: 3,
        previous_version: 2,
        draft_revision: 4,
        changes: [
          { kind: "question", action: "added", template: "visit", key: "f", title: "Fridge ok?" },
          {
            kind: "question",
            action: "changed",
            template: "visit",
            key: "price",
            title: "Price",
            conditions: ["visible_if"],
          },
        ],
      }),
    );
    await open(fake);
    await click("Publish");
    expect(
      await screen.findByText("Published version 3. It is now the current version."),
    ).toBeTruthy();
    expect(screen.getByText("1 question added, condition changed at “Price”.")).toBeTruthy();
    const changes = within(screen.getByRole("list", { name: "Changes" })).getAllByRole("listitem");
    expect(changes.map((li) => li.textContent)).toEqual([
      "Question “Fridge ok?” added",
      "Question “Price” changed: condition visible_if",
    ]);
    const post = fake.requests.find((r) => r.url.endsWith("/publish"));
    expect(await post?.json()).toEqual({ revision: 3 });
    await waitFor(() => expect(callsOf(fake, `GET ${BASE}/config-versions`)).toHaveLength(2));
  });

  test("the first version has no summary", async () => {
    const fake = server().on(`POST ${BASE}/config-draft/publish`, () =>
      json(201, { ...V1, previous_version: null, changes: null, draft_revision: 4 }),
    );
    await open(fake);
    await click("Publish");
    expect(await screen.findByText("The first version.")).toBeTruthy();
    expect(screen.queryByText(/plan rule/)).toBeNull();
  });

  test("plan rules whose templates the version dropped: a warning with the visit plan link", async () => {
    const fake = server().on(`POST ${BASE}/config-draft/publish`, () =>
      json(201, {
        ...V2,
        version: 3,
        previous_version: 2,
        draft_revision: 4,
        changes: [],
        plan_rules_without_template: [{ template_key: "audit", rules: 1 }],
      }),
    );
    await open(fake);
    await click("Publish");
    const link = await screen.findByRole("link", { name: "Open the visit plan" });
    const warning = link.closest("p") as HTMLElement;
    expect(warning.textContent).toBe(
      "1 plan rule uses a template that is not in this version: audit (1). Their planned visits show “No visit form”. Open the visit plan",
    );
    expect(link.getAttribute("href")).toBe(`/projects/${IDS.project}/plan`);
  });

  test("devices whose app does not understand the version: a warning with the list", async () => {
    const fake = server().on(`POST ${BASE}/config-draft/publish`, () =>
      json(201, {
        ...V2,
        version: 3,
        previous_version: 2,
        draft_revision: 4,
        changes: [],
        plan_rules_without_template: [],
        outdated_devices: [
          {
            device_id: "7d0c8f8e-3b1a-4c55-9a51-0f4f1d2b6a10",
            user_id: IDS.user,
            user_name: "Anna Field",
            model: "Samsung Galaxy A15",
            app_version: "1.3.0+5",
            max_schema_version: null,
          },
        ],
      }),
    );
    await open(fake);
    await click("Publish");
    const list = await screen.findByRole("list", { name: "Outdated devices" });
    expect(within(list).getByRole("listitem").textContent).toBe(
      "Anna Field — Samsung Galaxy A15, app 1.3.0+5",
    );
    expect(
      screen.getByText(
        "1 device has an app that does not understand this version. They keep using the previous version until the app is updated:",
      ),
    ).toBeTruthy();
  });

  test("no outdated devices: no warning", async () => {
    const fake = server().on(`POST ${BASE}/config-draft/publish`, () =>
      json(201, {
        ...V2,
        previous_version: 1,
        changes: [],
        draft_revision: 4,
        outdated_devices: [],
      }),
    );
    await open(fake);
    await click("Publish");
    expect(await screen.findByText(/Published version 2/)).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Outdated devices" })).toBeNull();
  });

  test("the list could not be read: the version is published, the admin is told", async () => {
    const fake = server().on(`POST ${BASE}/config-draft/publish`, () =>
      json(201, {
        ...V2,
        previous_version: 1,
        changes: [],
        draft_revision: 4,
        outdated_devices: null,
      }),
    );
    await open(fake);
    await click("Publish");
    expect(await screen.findByText(/Published version 2/)).toBeTruthy();
    expect(
      screen.getByText(
        "Could not check which devices understand this version. The version is published.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Outdated devices" })).toBeNull();
  });

  test("a refused draft lists its errors with the place in the document", async () => {
    const fake = server().on(`POST ${BASE}/config-draft/publish`, () =>
      json(422, {
        statusCode: 422,
        error: "Unprocessable Entity",
        message: "The document cannot be published",
        issues: [
          {
            path: "templates.0.blocks.0.questions.0.type",
            code: "key_type_changed",
            message:
              'Key "price" was a boolean in version 1; a key never changes its type, use a new key',
          },
        ],
      }),
    );
    await open(fake);
    await click("Publish");
    const errors = await screen.findByRole("table", { name: "Errors" });
    expect(within(errors).getByText("visit › checks › price › type")).toBeTruthy();
    expect(within(errors).getByText("templates.0.blocks.0.questions.0.type")).toBeTruthy();
    expect(
      within(errors).getByText(
        'Key "price" was a boolean in version 1; a key never changes its type, use a new key',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText("The draft was not published; the current version is unchanged."),
    ).toBeTruthy();
  });

  test("a conflict on upload: who saved when, keep my file, load the current draft", async () => {
    const createObjectURL = vi.fn(() => "blob:mine");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const theirs = { ...DRAFT, revision: 4, saved_at: "2026-10-16T11:00:00.000Z" };
    const fake = server().on(`PUT ${BASE}/config-draft`, () => conflict(theirs));
    await open(fake);
    const mine = { ...DOCUMENT, currency: "PLN" };
    await upload(JSON.stringify(mine));
    expect(await screen.findByText(/^Another admin saved the draft at /)).toBeTruthy();

    await click("Download my file");
    const blob = (createObjectURL.mock.calls[0] as unknown as [Blob])[0];
    expect(JSON.parse(await blob.text())).toEqual(mine);
    expect((anchorClick.mock.contexts[0] as HTMLAnchorElement).download).toBe(
      "visit-template-mine.json",
    );

    // Nothing goes out until the current draft is loaded: Publish would publish theirs unseen.
    for (const name of ["Upload to draft", "Publish", "Revert changes"]) {
      expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
    }

    const before = callsOf(fake, `GET ${BASE}/config-draft`).length;
    await click("Load current draft");
    await waitFor(() =>
      expect(callsOf(fake, `GET ${BASE}/config-draft`).length).toBeGreaterThan(before),
    );
    expect(screen.queryByText(/^Another admin saved the draft/)).toBeNull();
    expect((screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  test("a conflict on publish has no file to keep", async () => {
    const fake = server().on(`POST ${BASE}/config-draft/publish`, () =>
      conflict({ ...DRAFT, revision: 4, saved_at: null }),
    );
    await open(fake);
    await click("Publish");
    expect(await screen.findByText(/^Another admin saved the draft\. Load/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Download my file" })).toBeNull();
  });

  test("Revert changes: the draft is the current version again", async () => {
    const fake = server().on(`POST ${BASE}/config-draft/revert`, () =>
      json(200, { ...DRAFT, revision: 4 }),
    );
    await open(fake);
    await click("Revert changes");
    expect(await screen.findByText("The draft is the current version again.")).toBeTruthy();
    const post = fake.requests.find((r) => r.url.endsWith("/revert"));
    expect(await post?.json()).toEqual({ revision: 3 });
  });

  test("a refused revert shows its message", async () => {
    const fake = server().on(`POST ${BASE}/config-draft/revert`, () =>
      json(409, {
        statusCode: 409,
        error: "Conflict",
        message: "Nothing is published yet: there is no version to revert to",
        code: "nothing_published",
        draft: DRAFT,
      }),
    );
    await open(fake);
    await click("Revert changes");
    expect(
      await screen.findByText("Nothing is published yet: there is no version to revert to"),
    ).toBeTruthy();
  });

  test("a file that is not JSON or not an object is refused before any request", async () => {
    const fake = server();
    await open(fake);
    await upload("{ not json");
    expect(await screen.findByText(/^Not a JSON file:/)).toBeTruthy();
    await upload("[1, 2]");
    expect(await screen.findByText("The file must hold one JSON object")).toBeTruthy();
    expect(fake.calls()).not.toContain(`PUT ${BASE}/config-draft`);
  });

  test("Upload without a file asks for one", async () => {
    await open(server());
    await click("Upload to draft");
    expect(await screen.findByText("Choose a JSON file")).toBeTruthy();
  });

  test("another refusal shows its message", async () => {
    const fake = server().on(`PUT ${BASE}/config-draft`, () =>
      json(403, { statusCode: 403, error: "Forbidden", message: "Only admins publish" }),
    );
    await open(fake);
    await upload(JSON.stringify(DOCUMENT));
    expect(await screen.findByText("Only admins publish")).toBeTruthy();
  });

  test("the draft is downloaded as a JSON file", async () => {
    const createObjectURL = vi.fn(() => "blob:draft");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await open(server());
    await click("Download draft");
    expect((anchorClick.mock.contexts[0] as HTMLAnchorElement).download).toBe(
      "visit-template-draft.json",
    );
    const blob = (createObjectURL.mock.calls[0] as unknown as [Blob])[0];
    expect(JSON.parse(await blob.text())).toEqual(DOCUMENT);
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

  test("an observer sees the versions but not the draft", async () => {
    const observer = user({
      memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "observer" }],
    });
    const fake = server();
    await open(fake, observer);
    expect(await screen.findByText(/^Current version: 2/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
    expect(fake.calls()).not.toContain(`GET ${BASE}/config-draft`);
  });

  test("Platform admin publishes; the template is the open section of the menu", async () => {
    await open(server(), platformAdmin());
    expect(await screen.findByRole("button", { name: "Publish" })).toBeTruthy();
    const template = (await projectMenu()).getByRole("link", { name: "Visit template" });
    expect(template.getAttribute("aria-current")).toBe("page");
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
