// Visit builder screen (task 2.9) on the fake API: the tree and the editor, keys from text and keys
// locked by published versions, autosave with revisions, per_product blocks with a SKU list,
// question types and options, conditions kept, publish, revert, conflicts, import and export.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "@/app";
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
import { autosave } from "./visit-builder-page";

const BASE = `/api/admin/v1/projects/${IDS.project}`;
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
const VISIBLE_IF = { q: "shelf_ok", op: "eq", value: false };

/** Version 1: one template, a block with a yes/no question and a select. */
const PUBLISHED = {
  schema_version: 1,
  config_version: 1,
  published_at: V1.published_at,
  currency: "EUR",
  templates: [
    {
      key: "visit",
      title: "Visit",
      blocks: [
        {
          key: "checks",
          title: "Checks",
          required: true,
          repeat: { mode: "single" },
          questions: [
            { key: "shelf_ok", type: "boolean", label: "Shelf ok?", required: true },
            {
              key: "reason",
              type: "select",
              label: "Reason",
              options: [{ key: "no_stock", label: "No stock" }],
              visible_if: VISIBLE_IF,
            },
          ],
        },
      ],
    },
  ],
};

/** The draft: version 1 and a question nobody published yet. */
function draftDocument() {
  const d = structuredClone(PUBLISHED);
  d.templates[0]?.blocks[0]?.questions.push({
    key: "fridge_ok",
    type: "boolean",
    label: "Fridge ok?",
  } as never);
  return d;
}

const LISTS = [
  { id: "1", key: "core", name: "Core assortment", kind: "matrix", active: true, size: 40 },
  { id: "2", key: "old", name: "Old list", kind: "static", active: false, size: 3 },
];

interface State {
  document: Record<string, unknown> | null;
  revision: number;
  saved_at: string | null;
}

function server(state: State = { document: draftDocument(), revision: 3, saved_at: null }) {
  const draft = () => ({ ...state, saved_by: state.saved_at ? IDS.user : null });
  return new FakeServer()
    .on(`GET ${BASE}`, () => json(200, PROJECT))
    .on(`GET ${BASE}/config-versions`, () => json(200, { current_version: 1, versions: [V1] }))
    .on(`GET ${BASE}/config-versions/1`, () => json(200, { ...V1, document: PUBLISHED }))
    .on(`GET ${BASE}/config-draft`, () => json(200, draft()))
    .on(`GET ${BASE}/product-lists`, () => json(200, LISTS))
    .on(`PUT ${BASE}/config-draft`, async (request) => {
      const body = (await request.json()) as { revision: number; document: State["document"] };
      if (body.revision !== state.revision) {
        return json(409, {
          statusCode: 409,
          error: "Conflict",
          message: "The draft was saved by someone else: load the current draft",
          code: "draft_conflict",
          draft: draft(),
        });
      }
      Object.assign(state, {
        document: body.document,
        revision: state.revision + 1,
        saved_at: "2026-10-16T10:00:00.000Z",
      });
      return json(200, draft());
    });
}

async function open(fake: FakeServer, who: SessionUser = projectAdmin(), wait = true) {
  const body = sessionBody(who);
  fake.on("POST /api/admin/v1/auth/login", () => json(200, body));
  const api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({ initialEntries: [`/projects/${IDS.project}/builder`] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  if (wait) await screen.findByRole("navigation", { name: "Structure" });
}

const tree = () => screen.getByRole("navigation", { name: "Structure" });
const editor = () => screen.getByRole("region", { name: "Editor" });
const pick = async (name: string) => userEvent.click(within(tree()).getByRole("button", { name }));
const field = (label: string) => within(editor()).getByLabelText(label) as HTMLInputElement;

/** Request bodies of the saves, in order. */
async function saves(fake: FakeServer) {
  const puts = fake.requests.filter((r) => r.method === "PUT");
  return Promise.all(puts.map((r) => r.clone().json())) as Promise<
    { revision: number; document: typeof PUBLISHED }[]
  >;
}

async function lastSaved(fake: FakeServer) {
  await waitFor(() => expect(fake.requests.some((r) => r.method === "PUT")).toBe(true));
  await waitFor(() =>
    expect(screen.getByRole("status", { name: "Save status" }).textContent).toBe(
      "All changes saved.",
    ),
  );
  const all = await saves(fake);
  const last = all.at(-1);
  if (!last) throw new Error("nothing saved");
  return last;
}

beforeEach(() => {
  autosave.delayMs = 10;
});
afterEach(() => vi.restoreAllMocks());

describe("Visit builder", () => {
  test("the tree of the draft; the template is selected; published keys are read-only", async () => {
    await open(server());
    expect(screen.getByText("Demo Merch · Visit builder")).toBeTruthy();
    expect(screen.getByText(/^Current version: 1\./)).toBeTruthy();
    const blocks = within(tree()).getByRole("list", { name: "Questions of Checks" });
    expect(
      within(blocks)
        .getAllByRole("button", { name: /^Question / })
        .map((b) => b.getAttribute("aria-label")),
    ).toEqual(["Question Shelf ok?", "Question Reason", "Question Fridge ok?"]);
    expect(field("Title").value).toBe("Visit");
    expect(field("Key").readOnly).toBe(true);
    expect(within(editor()).getByText("Published: the key cannot change.")).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "Preview" })).toBeTruthy();

    await pick("Question Fridge ok?");
    expect(field("Key").readOnly).toBe(false);
    await pick("Question Shelf ok?");
    expect(field("Key").readOnly).toBe(true);
  });

  test("+ block and + question: keys from the text; autosave with the revision", async () => {
    const fake = server();
    await open(fake);
    await userEvent.click(screen.getByRole("button", { name: "Add a block to Visit" }));
    expect(field("Title").value).toBe("New block");
    await userEvent.clear(field("Title"));
    await userEvent.type(field("Title"), "Shelf audit");
    expect(field("Key").value).toBe("shelf_audit");
    await userEvent.click(screen.getByRole("button", { name: "Add a question to Shelf audit" }));
    await userEvent.clear(field("Text"));
    await userEvent.type(field("Text"), "Shelf ok?");
    // `shelf_ok` is taken in the template (and published): the next free key.
    expect(field("Key").value).toBe("shelf_ok_2");
    await userEvent.clear(field("Key"));
    await userEvent.type(field("Key"), "Bad key");
    expect(within(editor()).getByText(/Lowercase letters, digits and _/)).toBeTruthy();
    await userEvent.clear(field("Key"));
    await userEvent.type(field("Key"), "shelf_audit_ok");

    const saved = await lastSaved(fake);
    const block = saved.document.templates[0]?.blocks[1];
    expect(block).toEqual({
      key: "shelf_audit",
      title: "Shelf audit",
      required: false,
      repeat: { mode: "single" },
      questions: [{ key: "shelf_audit_ok", type: "boolean", label: "Shelf ok?", required: false }],
    });
    // Each save is based on the revision the previous one returned.
    const revisions = (await saves(fake)).map((s) => s.revision);
    expect(revisions[0]).toBe(3);
    expect(revisions).toEqual(revisions.map((_, i) => 3 + i));
    // Conditions of other questions are kept as they were.
    expect(saved.document.templates[0]?.blocks[0]?.questions[1]?.visible_if).toEqual(VISIBLE_IF);
  });

  test("a per_product block with a SKU list of the project", async () => {
    const fake = server();
    await open(fake);
    await pick("Block Checks");
    await userEvent.selectOptions(field("Questions are asked"), "For each SKU of a list");
    expect(within(editor()).getAllByText("Choose a list").length).toBeGreaterThan(0);
    const lists = within(field("SKU list") as unknown as HTMLElement).getAllByRole("option");
    // Inactive lists are not offered.
    expect(lists.map((o) => o.textContent)).toEqual([
      "Choose a list",
      "Core assortment (matrix, 40 SKU)",
    ]);
    await userEvent.selectOptions(field("SKU list"), "core");
    expect(within(tree()).getByText("· per SKU")).toBeTruthy();
    expect(within(editor()).getByText("Product filter")).toBeTruthy();
    expect(within(editor()).getByText("Every SKU of the list.")).toBeTruthy();
    await userEvent.click(field("Required"));
    const saved = await lastSaved(fake);
    expect(saved.document.templates[0]?.blocks[0]).toMatchObject({
      required: false,
      repeat: { mode: "per_product", product_list: "core" },
    });
  });

  test("question: type, parameters, options with their keys; the condition is shown and kept", async () => {
    const fake = server();
    await open(fake);
    await pick("Question Reason");
    expect(within(editor()).getByText(/"q": "shelf_ok"/)).toBeTruthy();
    // A published option keeps its key; a new one gets one from its text.
    expect((within(editor()).getByLabelText("Option key") as HTMLInputElement).readOnly).toBe(true);
    await userEvent.click(within(editor()).getByRole("button", { name: "+ option" }));
    const texts = within(editor()).getAllByLabelText("Option text") as HTMLInputElement[];
    expect(texts.map((t) => t.value)).toEqual(["No stock", "Option 2"]);
    const lastText = texts[1];
    if (!lastText) throw new Error();
    await userEvent.clear(lastText);
    await userEvent.type(lastText, "Delisted");
    await userEvent.type(field("Hint"), "Why is it missing?");
    await userEvent.click(within(editor()).getByRole("button", { name: "Delete option No stock" }));

    let saved = await lastSaved(fake);
    expect(saved.document.templates[0]?.blocks[0]?.questions[1]).toEqual({
      key: "reason",
      type: "select",
      label: "Reason",
      hint: "Why is it missing?",
      options: [{ key: "delisted", label: "Delisted" }],
      visible_if: VISIBLE_IF,
    });

    // A published question keeps its type (RFC-2): the unpublished one changes it.
    expect((field("Type") as unknown as HTMLSelectElement).disabled).toBe(true);
    expect(within(editor()).getByText(/Published: the type cannot change/)).toBeTruthy();
    await pick("Question Fridge ok?");
    await userEvent.type(field("Hint"), "Why is it missing?");
    await userEvent.selectOptions(field("Type"), "Single choice");
    expect(within(editor()).getAllByLabelText("Option text")).toHaveLength(1);
    await userEvent.selectOptions(field("Type"), "Photo");
    expect(within(editor()).queryByText("Options")).toBeNull();
    await userEvent.type(field("Photos at most"), "3");
    await userEvent.click(field("Allow gallery"));
    await userEvent.type(field("Photos at least"), "x");
    expect(within(editor()).getByText("Enter a number")).toBeTruthy();
    saved = await lastSaved(fake);
    expect(saved.document.templates[0]?.blocks[0]?.questions[2]).toEqual({
      key: "fridge_ok",
      type: "photo",
      label: "Fridge ok?",
      hint: "Why is it missing?",
      max_count: 3,
      allow_gallery: true,
    });

    await userEvent.selectOptions(field("Type"), "Money");
    await userEvent.type(field("Minimum"), "1,5");
    expect(within(editor()).getByText("A decimal number, e.g. 12.50")).toBeTruthy();
    await userEvent.selectOptions(field("Type"), "Number");
    await userEvent.type(field("Maximum"), "1.5");
    await userEvent.click(field("Whole numbers only"));
    saved = await lastSaved(fake);
    expect(saved.document.templates[0]?.blocks[0]?.questions[2]).toMatchObject({
      type: "number",
      max: 1.5,
      integer: true,
    });
    expect(saved.document.templates[0]?.blocks[0]?.questions[2]).not.toHaveProperty("min");
  });

  test("template settings: unplanned visits, GPS, duration, currency", async () => {
    const fake = server();
    await open(fake);
    await userEvent.click(field("Allow unplanned visits"));
    await userEvent.click(field("Require GPS at the outlet"));
    await userEvent.type(field("Geofence radius, m"), "150");
    await userEvent.type(field("At most, minutes"), "120");
    await userEvent.clear(field("Currency"));
    expect(within(editor()).getByText("Three capital letters, e.g. EUR")).toBeTruthy();
    await userEvent.type(field("Currency"), "PLN");
    let saved = await lastSaved(fake);
    expect(saved.document.currency).toBe("PLN");
    expect(saved.document.templates[0]).toMatchObject({
      allow_unplanned: true,
      gps: { required: true, radius_m: 150 },
      duration: { max_minutes: 120 },
    });
    await userEvent.click(field("Require GPS at the outlet"));
    await userEvent.clear(field("Geofence radius, m"));
    await userEvent.clear(field("At most, minutes"));
    saved = await lastSaved(fake);
    expect(saved.document.templates[0]).not.toHaveProperty("gps");
    expect(saved.document.templates[0]).not.toHaveProperty("duration");
  });

  test("delete a question, a block and a template; + template", async () => {
    const fake = server();
    await open(fake);
    await pick("Question Fridge ok?");
    await userEvent.click(within(editor()).getByRole("button", { name: "Delete question" }));
    expect(within(tree()).queryByRole("button", { name: "Question Fridge ok?" })).toBeNull();
    expect(field("Title").value).toBe("Checks");
    await userEvent.click(within(editor()).getByRole("button", { name: "Delete block" }));
    expect(field("Title").value).toBe("Visit");
    await userEvent.click(within(editor()).getByRole("button", { name: "Delete template" }));
    expect(within(tree()).getByText("No templates yet.")).toBeTruthy();
    expect(within(editor()).getByText(/Select a template, block or question/)).toBeTruthy();
    await userEvent.click(within(tree()).getByRole("button", { name: "+ template" }));
    expect(field("Key").value).toBe("new_template");
    const saved = await lastSaved(fake);
    expect(saved.document.templates).toEqual([
      { key: "new_template", title: "New template", blocks: [] },
    ]);
  });

  test("Publish saves pending edits first, then publishes that revision and starts over", async () => {
    const state: State = { document: draftDocument(), revision: 3, saved_at: null };
    const fake = server(state).on(`POST ${BASE}/config-draft/publish`, async (request) => {
      const { revision } = (await request.json()) as { revision: number };
      state.revision = revision + 1;
      return json(201, {
        version: 2,
        published_at: "2026-10-16T11:00:00.000Z",
        published_by: IDS.user,
        previous_version: 1,
        draft_revision: state.revision,
        changes: [
          { kind: "question", action: "added", template: "visit", key: "fridge_ok", title: "F" },
        ],
      });
    });
    autosave.delayMs = 60_000;
    await open(fake);
    await pick("Question Fridge ok?");
    await userEvent.type(field("Text"), "!");
    expect(screen.getByRole("status", { name: "Save status" }).textContent).toBe(
      "Unsaved changes…",
    );
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(
      await screen.findByText("Published version 2. It is now the current version."),
    ).toBeTruthy();
    const post = fake.requests.find((r) => r.url.endsWith("/publish"));
    expect(await post?.json()).toEqual({ revision: 4 });
    expect((await saves(fake))[0]?.revision).toBe(3);
    // Started over from the draft: the template is selected again.
    await waitFor(() => expect(field("Title").value).toBe("Visit"));
  });

  test("publication errors: the place selects the element", async () => {
    const fake = server().on(`POST ${BASE}/config-draft/publish`, () =>
      json(422, {
        statusCode: 422,
        error: "Unprocessable Entity",
        message: "The document cannot be published",
        issues: [
          {
            path: "templates.0.blocks.0.questions.1.type",
            code: "unsupported",
            message: "Only boolean and photo questions can be published for now",
          },
        ],
      }),
    );
    await open(fake);
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    const errors = await screen.findByRole("table", { name: "Errors" });
    await userEvent.click(
      within(errors).getByRole("button", { name: "visit › checks › reason › type" }),
    );
    expect(field("Text").value).toBe("Reason");
  });

  test("a conflict stops autosave: load the current draft or download my file", async () => {
    const state: State = { document: draftDocument(), revision: 3, saved_at: null };
    const fake = server(state);
    await open(fake);
    state.revision = 7; // another admin saved meanwhile
    // One keystroke: after the conflict the fields are disabled, so a second one may not land.
    await userEvent.type(field("Title"), "2");
    expect(await screen.findByText(/Another admin saved the draft/)).toBeTruthy();
    expect(screen.getByRole("status", { name: "Save status" }).textContent).toBe("Not saved.");
    expect((screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    const createObjectURL = vi.fn(() => "blob:mine");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await userEvent.click(screen.getByRole("button", { name: "Download my file" }));
    const blob = (createObjectURL.mock.calls[0] as unknown as [Blob])[0];
    expect(JSON.parse(await blob.text()).templates[0].title).toBe("Visit2");

    await userEvent.click(screen.getByRole("button", { name: "Load current draft" }));
    await waitFor(() => expect(screen.queryByText(/Another admin saved the draft/)).toBeNull());
    expect(field("Title").value).toBe("Visit");
    await userEvent.type(field("Title"), "!");
    const saved = await lastSaved(fake);
    expect(saved.revision).toBe(7);
  });

  test("a failed save says so and retries", async () => {
    let fail = true;
    const fake = server();
    const put = fake.handlers.get(`PUT ${BASE}/config-draft`);
    fake.on(`PUT ${BASE}/config-draft`, (r) =>
      fail ? refused(500, "Internal Server Error") : (put?.(r) ?? refused(500, "x")),
    );
    await open(fake);
    await userEvent.type(field("Title"), "!");
    expect(await screen.findByText(/^Could not save: Internal Server Error/)).toBeTruthy();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    const saved = await lastSaved(fake);
    expect(saved.document.templates[0]?.title).toBe("Visit!");
  });

  test("Revert changes, then the draft is read again", async () => {
    const state: State = { document: draftDocument(), revision: 3, saved_at: null };
    const fake = server(state).on(`POST ${BASE}/config-draft/revert`, () => {
      Object.assign(state, { document: PUBLISHED, revision: 4 });
      return json(200, { ...state, saved_by: IDS.user });
    });
    await open(fake);
    await userEvent.click(screen.getByRole("button", { name: "Revert changes" }));
    expect(await screen.findByText("The draft is the current version again.")).toBeTruthy();
    await waitFor(() =>
      expect(within(tree()).queryByRole("button", { name: "Question Fridge ok?" })).toBeNull(),
    );
  });

  test("import a JSON file into the draft; export the draft", async () => {
    const state: State = { document: draftDocument(), revision: 3, saved_at: null };
    const fake = server(state);
    await open(fake);
    const imported = structuredClone(PUBLISHED);
    if (imported.templates[0]) imported.templates[0].title = "Imported";
    const input = screen.getByLabelText("Template file (JSON)");
    await userEvent.upload(
      input,
      new File([JSON.stringify(imported)], "t.json", { type: "application/json" }),
    );
    expect(
      await screen.findByText(
        "The file is in the draft. Publish it to make it the current version.",
      ),
    ).toBeTruthy();
    await waitFor(() => expect(field("Title").value).toBe("Imported"));

    await userEvent.upload(
      screen.getByLabelText("Template file (JSON)"),
      new File(["{"], "t.json", { type: "application/json" }),
    );
    expect(await screen.findByText(/^Not a JSON file/)).toBeTruthy();

    const createObjectURL = vi.fn(() => "blob:draft");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await userEvent.click(screen.getByRole("button", { name: "Export JSON" }));
    const blob = (createObjectURL.mock.calls[0] as unknown as [Blob])[0];
    expect(JSON.parse(await blob.text())).toEqual(imported);
  });

  test("an empty draft starts a new document", async () => {
    const fake = server({ document: null, revision: 0, saved_at: null });
    await open(fake);
    expect(within(tree()).getByText("No templates yet.")).toBeTruthy();
    await userEvent.click(within(tree()).getByRole("button", { name: "+ template" }));
    await userEvent.click(
      within(tree()).getByRole("button", { name: "Add a block to New template" }),
    );
    const saved = await lastSaved(fake);
    expect(saved.document).toMatchObject({
      schema_version: 1,
      templates: [{ key: "new_template" }],
    });
  });

  test("a draft the builder cannot open", async () => {
    await open(server({ document: { templates: "x" }, revision: 2, saved_at: null })).catch(
      () => {},
    );
    expect(
      await screen.findByText(/The draft is not a visit template the builder can open/),
    ).toBeTruthy();
    expect((screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  test("an observer is not let in", async () => {
    const fake = server();
    const body = sessionBody(
      user({
        memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "observer" }],
      }),
    );
    fake.on("POST /api/admin/v1/auth/login", () => json(200, body));
    const api = fakeApi(fake);
    await api.signIn(body.user.email, "pw");
    const history = createMemoryHistory({ initialEntries: [`/projects/${IDS.project}/builder`] });
    render(<App api={api} queryClient={new QueryClient()} history={history} />);
    expect(
      await screen.findByText("Only Platform admin and the Project admin edit the visit template."),
    ).toBeTruthy();
    expect(fake.calls()).not.toContain(`GET ${BASE}/config-draft`);
  });
});
