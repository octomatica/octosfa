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

const outlet = (n: number, code: string, format: string) => ({
  id: `0d000000-0000-4000-8000-00000000000${n}`,
  external_code: code,
  name: `Shop ${code}`,
  address: null,
  city: "Warsaw",
  region: null,
  chain: "A",
  channel: null,
  latitude: null,
  longitude: null,
  geofence_radius_m: null,
  timezone: "Europe/Warsaw",
  attributes: { format },
  active: true,
  assignees: [],
});
const OUTLETS = [outlet(1, "SHOP-1", "super"), outlet(2, "SHOP-2", "hyper")];
const product = (n: number, brand: string) => ({
  id: `0e000000-0000-4000-8000-00000000000${n}`,
  external_code: `SKU-${n}`,
  name: `${brand} ${n}`,
  brand,
  category: "Drinks",
  attributes: { size: "1l" },
  active: true,
});
const PRODUCTS = [product(1, "Acme"), product(2, "Other")];
const ASSORTMENT = [
  {
    list: { id: "1", key: "core", name: "Core assortment", kind: "matrix", active: true },
    products: PRODUCTS,
  },
];

/** A page of `outlets` as the API gives it: `search` by code and name, `total` of all matches. */
function outletPage(
  request: Request,
  outlets: readonly ReturnType<typeof outlet>[],
  total?: number,
) {
  const search = new URL(request.url).searchParams.get("search")?.toLowerCase();
  if (!search) return json(200, { total: total ?? outlets.length, outlets });
  const found = outlets.filter((o) =>
    `${o.external_code} ${o.name}`.toLowerCase().includes(search),
  );
  return json(200, { total: found.length, outlets: found });
}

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
    .on(`GET ${BASE}/outlets`, (request) => outletPage(request, OUTLETS))
    .on(`GET ${BASE}/products`, () =>
      json(200, { total: PRODUCTS.length, products: PRODUCTS, brands: [], categories: [] }),
    )
    .on(`GET ${BASE}/outlets/${OUTLETS[1]?.id}/assortment`, () => json(200, ASSORTMENT))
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
    // A long name is cut to the column width; the full name and type stay in the tooltip.
    expect(
      within(blocks).getByRole("button", { name: "Question Shelf ok?" }).getAttribute("title"),
    ).toBe("Shelf ok? · Yes / No");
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
    expect(within(editor()).getByText("Every SKU of the list")).toBeTruthy();
    await userEvent.click(field("Required"));
    const saved = await lastSaved(fake);
    expect(saved.document.templates[0]?.blocks[0]).toMatchObject({
      required: false,
      repeat: { mode: "per_product", product_list: "core" },
    });
  });

  test("question: options with their keys; the condition is shown and kept; a published type is fixed", async () => {
    const fake = server();
    await open(fake);
    await pick("Question Reason");
    expect(within(editor()).getAllByLabelText("In words")[0]?.textContent).toBe(
      "Show if Shelf ok? = No",
    );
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

    const saved = await lastSaved(fake);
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
  });

  // Apart from the options above: together they ran past the timeout on a busy CI runner.
  test("question: an unpublished one changes its type; parameters of each type", async () => {
    const fake = server();
    await open(fake);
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
    let saved = await lastSaved(fake);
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
            code: "key_type_changed",
            message:
              'Key "reason" was a boolean in version 1; a key never changes its type, use a new key',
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

// ——— Task 2.10: the condition editor, the «only backwards» warning and the preview. ———

/** The section of a condition in the editor. */
const conditionSection = (title: string) => within(editor()).getByRole("region", { name: title });
const rows = (section: HTMLElement) =>
  within(section).getAllByRole("listitem", { name: "Condition" });
const inWords = (section: HTMLElement) => within(section).getByLabelText("In words").textContent;
const select = (scope: HTMLElement, label: string) =>
  within(scope).getByLabelText(label) as HTMLSelectElement;
const optionTexts = (el: HTMLSelectElement) => [...el.options].map((o) => o.textContent);

/** A draft with conditions of every place: by a question below, a negation, a per_product block. */
function conditionsDraft() {
  const d = draftDocument() as unknown as {
    templates: { applies_to?: unknown; blocks: Record<string, unknown>[] }[];
  };
  const [t] = d.templates;
  if (!t) throw new Error();
  const questions = t.blocks[0]?.questions as Record<string, unknown>[];
  questions[0] = { ...questions[0], visible_if: { q: "fridge_ok", op: "answered" } };
  questions[1] = { ...questions[1], visible_if: { not: { q: "shelf_ok", op: "eq", value: true } } };
  return d as unknown as Record<string, unknown>;
}

describe("Condition editor", () => {
  test("a condition by an earlier answer and by an outlet attribute, groups up to three levels", async () => {
    const fake = server();
    await open(fake);
    await pick("Question Fridge ok?");
    const section = conditionSection("Show if…");
    expect(inWords(section)).toBe("Always shown");
    await userEvent.click(within(section).getByRole("button", { name: "+ condition" }));
    let [first] = rows(section);
    if (!first) throw new Error();
    // Only the questions above, then the outlet attributes of the project.
    expect(optionTexts(select(first, "Source"))).toEqual([
      "Shelf ok?",
      "Reason",
      "city",
      "region",
      "chain",
      "channel",
      "format",
    ]);
    expect(optionTexts(select(first, "Operator"))).toEqual([
      "=",
      "≠",
      "in",
      "not in",
      "is answered",
      "is not answered",
    ]);
    expect(within(first).getByText("Enter a value.")).toBeTruthy();
    await userEvent.selectOptions(select(first, "Value"), "Yes");
    let saved = await lastSaved(fake);
    expect(saved.document.templates[0]?.blocks[0]?.questions[2]).toMatchObject({
      visible_if: { q: "shelf_ok", op: "eq", value: true },
    });
    expect(inWords(section)).toBe("Show if Shelf ok? = Yes");

    await userEvent.click(
      within(section).getAllByRole("button", { name: "+ condition" })[0] as HTMLElement,
    );
    let second = rows(section)[1] as HTMLElement;
    await userEvent.selectOptions(select(second, "Source"), "attr:format");
    // A yes/no value does not fit an attribute: it goes away.
    await userEvent.type(within(second).getByLabelText("Value"), "hyper");
    await userEvent.selectOptions(select(section, "Match"), "any");
    expect(inWords(section)).toBe("Show if Shelf ok? = Yes or format = hyper");
    await userEvent.selectOptions(select(second, "Operator"), "in");
    second = rows(section)[1] as HTMLElement;
    expect((within(second).getByLabelText("Values") as HTMLInputElement).value).toBe("hyper");
    await userEvent.type(within(second).getByLabelText("Values"), ", super");
    saved = await lastSaved(fake);
    expect(saved.document.templates[0]?.blocks[0]?.questions[2]?.visible_if).toEqual({
      any: [
        { q: "shelf_ok", op: "eq", value: true },
        { attr: "format", op: "in", value: ["hyper", "super"] },
      ],
    });

    // «+ group» down to the third level.
    await userEvent.click(
      within(section).getAllByRole("button", { name: "+ group" })[0] as HTMLElement,
    );
    const level2 = within(section).getByRole("group", { name: "Group" });
    await userEvent.click(within(level2).getByRole("button", { name: "+ group" }));
    const level3 = within(level2).getByRole("group", { name: "Group" });
    expect(
      (within(level3).getByRole("button", { name: "+ group" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    await userEvent.selectOptions(select(level3, "Value"), "No");
    await userEvent.selectOptions(within(level3).getByLabelText("Match"), "all");
    saved = await lastSaved(fake);
    expect(saved.document.templates[0]?.blocks[0]?.questions[2]?.visible_if).toMatchObject({
      any: [
        {},
        {},
        { any: [{ q: "shelf_ok" }, { all: [{ q: "shelf_ok", op: "eq", value: false }] }] },
      ],
    });
    await userEvent.click(within(level3).getByRole("button", { name: "Remove group" }));
    await userEvent.click(within(level2).getByRole("button", { name: "Remove group" }));
    // Operators without a value; removing every row removes the condition.
    first = rows(section)[0] as HTMLElement;
    await userEvent.selectOptions(select(first, "Operator"), "answered");
    expect(within(first).queryByLabelText("Value")).toBeNull();
    expect(inWords(section)).toBe("Show if Shelf ok? is answered or format in (hyper, super)");
    while (within(section).queryAllByRole("button", { name: "Remove condition" }).length > 0) {
      await userEvent.click(
        within(section).getAllByRole("button", { name: "Remove condition" })[0] as HTMLElement,
      );
    }
    expect(inWords(section)).toBe("Always shown");
    saved = await lastSaved(fake);
    expect(saved.document.templates[0]?.blocks[0]?.questions[2]).not.toHaveProperty("visible_if");
  });

  test("read-only parts, a question below, applies_to and product_filter", async () => {
    const fake = server({ document: conditionsDraft(), revision: 3, saved_at: null });
    await open(fake);
    await pick("Question Reason");
    let section = conditionSection("Show if…");
    const readOnly = within(section).getByRole("listitem", { name: "Read-only condition" });
    expect(readOnly.textContent).toContain("not (Shelf ok? = Yes)");
    expect(readOnly.textContent).toContain("A negation (not) is not edited here.");
    await userEvent.click(within(readOnly).getByRole("button", { name: "Replace" }));
    expect(within(section).getByText("Enter a value.")).toBeTruthy();
    let saved = await lastSaved(fake);
    expect(saved.document.templates[0]?.blocks[0]?.questions[1]?.visible_if).toEqual({
      q: "shelf_ok",
      op: "eq",
    });

    await pick("Question Shelf ok?");
    section = conditionSection("Show if…");
    const [row] = rows(section);
    if (!row) throw new Error();
    expect(select(row, "Source").value).toBe("q:fridge_ok");
    expect(optionTexts(select(row, "Source"))[0]).toBe("fridge_ok (not available here)");
    expect(within(row).getByText(/a condition reads only questions above it/)).toBeTruthy();

    await pick("Template Visit");
    section = conditionSection("Applies to");
    expect(inWords(section)).toBe("Use at every outlet");
    await userEvent.click(within(section).getByRole("button", { name: "+ condition" }));
    const groups = [
      ...select(rows(section)[0] as HTMLElement, "Source").querySelectorAll("optgroup"),
    ];
    expect(groups.map((g) => g.label)).toEqual(["Outlet attributes"]);

    await pick("Block Checks");
    await userEvent.selectOptions(field("Questions are asked"), "For each SKU of a list");
    await userEvent.selectOptions(field("SKU list"), "core");
    section = conditionSection("Product filter");
    await userEvent.click(within(section).getByRole("button", { name: "+ condition" }));
    const filterRow = rows(section)[0] as HTMLElement;
    expect(optionTexts(select(filterRow, "Source"))).toEqual([
      "city",
      "region",
      "chain",
      "channel",
      "format",
      "brand",
      "category",
      "size",
    ]);
    await userEvent.selectOptions(select(filterRow, "Source"), "product_attr:brand");
    await userEvent.type(within(filterRow).getByLabelText("Value"), "Acme");
    expect(inWords(section)).toBe("Only SKU where brand = Acme");
    saved = await lastSaved(fake);
    expect(saved.document.templates[0]?.blocks[0]?.repeat).toEqual({
      mode: "per_product",
      product_list: "core",
      product_filter: { product_attr: "brand", op: "eq", value: "Acme" },
    });
    await userEvent.click(within(section).getByRole("button", { name: "Remove condition" }));
    saved = await lastSaved(fake);
    expect(saved.document.templates[0]?.blocks[0]?.repeat).toEqual({
      mode: "per_product",
      product_list: "core",
    });
  });

  test("a deletion that breaks «only backwards» warns: undo, or keep the change", async () => {
    const fake = server();
    await open(fake);
    await pick("Question Shelf ok?");
    await userEvent.click(within(editor()).getByRole("button", { name: "Delete question" }));
    const warning = screen.getByRole("alert", { name: "Broken conditions" });
    expect(warning.textContent).toContain("«Reason» reads «shelf_ok», which is gone.");
    await userEvent.click(within(warning).getByRole("button", { name: /«Reason»/ }));
    expect(field("Text").value).toBe("Reason");
    await userEvent.click(within(warning).getByRole("button", { name: "Undo" }));
    expect(screen.queryByRole("alert", { name: "Broken conditions" })).toBeNull();
    let saved = await lastSaved(fake);
    expect(saved.document.templates[0]?.blocks[0]?.questions.map((q) => q.key)).toEqual([
      "shelf_ok",
      "reason",
      "fridge_ok",
    ]);

    await pick("Question Shelf ok?");
    await userEvent.click(within(editor()).getByRole("button", { name: "Delete question" }));
    await userEvent.click(screen.getByRole("button", { name: "Keep the change" }));
    expect(screen.queryByRole("alert", { name: "Broken conditions" })).toBeNull();
    saved = await lastSaved(fake);
    expect(saved.document.templates[0]?.blocks[0]?.questions.map((q) => q.key)).toEqual([
      "reason",
      "fridge_ok",
    ]);
    // A deletion that breaks nothing does not warn.
    await pick("Question Fridge ok?");
    await userEvent.click(within(editor()).getByRole("button", { name: "Delete question" }));
    expect(screen.queryByRole("alert", { name: "Broken conditions" })).toBeNull();
  });

  test("«Undo» is offered only until the next edit", async () => {
    const fake = server();
    await open(fake);
    await pick("Question Shelf ok?");
    await userEvent.click(within(editor()).getByRole("button", { name: "Delete question" }));
    const warning = screen.getByRole("alert", { name: "Broken conditions" });
    expect(within(warning).getByRole("button", { name: "Undo" })).toBeTruthy();
    await pick("Question Fridge ok?");
    await userEvent.type(field("Hint"), "x");
    expect(within(warning).queryByRole("button", { name: "Undo" })).toBeNull();
    expect(within(warning).getByText(/The draft changed since/)).toBeTruthy();
    const saved = await lastSaved(fake);
    expect(saved.document.templates[0]?.blocks[0]?.questions.map((q) => q.key)).toEqual([
      "reason",
      "fridge_ok",
    ]);
  });

  test("a drag that puts a block above the question it reads warns «is now below it»", async () => {
    const d = draftDocument() as unknown as { templates: { blocks: Record<string, unknown>[] }[] };
    d.templates[0]?.blocks.push({
      key: "fridge",
      title: "Fridge",
      repeat: { mode: "single" },
      visible_if: { q: "fridge_ok", op: "eq", value: true },
      questions: [{ key: "temp", type: "number", label: "Temperature" }],
    });
    // jsdom lays nothing out: each element gets its own row, in document order.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const top = [...document.querySelectorAll("*")].indexOf(this) * 10;
      return {
        x: 0,
        y: top,
        top,
        left: 0,
        width: 200,
        height: 10,
        bottom: top + 10,
        right: 200,
        toJSON: () => ({}),
      } as DOMRect;
    });
    const fake = server({ document: d as never, revision: 3, saved_at: null });
    await open(fake);
    const handle = within(tree()).getByRole("button", { name: "Drag Fridge" });
    handle.focus();
    await userEvent.keyboard(" ");
    await userEvent.keyboard("{ArrowUp}");
    await userEvent.keyboard(" ");
    const warning = await screen.findByRole("alert", { name: "Broken conditions" });
    expect(warning.textContent).toContain("«Fridge» reads «Fridge ok?», which is now below it.");
    const saved = await lastSaved(fake);
    expect(saved.document.templates[0]?.blocks.map((b) => b.key)).toEqual(["fridge", "checks"]);
  });
});

/** A draft for the preview: a block at hyper outlets and a per_product block filtered by brand. */
function previewDraft() {
  const d = draftDocument() as unknown as {
    templates: { applies_to?: unknown; blocks: Record<string, unknown>[] }[];
  };
  const [t] = d.templates;
  if (!t) throw new Error();
  t.applies_to = { attr: "format", op: "eq", value: "hyper" };
  const questions = t.blocks[0]?.questions as Record<string, unknown>[];
  questions[2] = { ...questions[2], visible_if: { attr: "format", op: "eq", value: "hyper" } };
  t.blocks.push({
    key: "shelf",
    title: "Shelf",
    required: false,
    repeat: {
      mode: "per_product",
      product_list: "core",
      product_filter: { product_attr: "brand", op: "eq", value: "Acme" },
    },
    questions: [
      { key: "on_shelf", type: "boolean", label: "On shelf?", required: true },
      {
        key: "why",
        type: "text",
        label: "Why?",
        visible_if: { q: "on_shelf", op: "eq", value: false },
      },
    ],
  });
  return d as unknown as Record<string, unknown>;
}

const phone = () => screen.getByRole("region", { name: "Phone" });
const previewQuestion = (label: string, scope: HTMLElement = phone()) =>
  within(scope).queryByRole("group", { name: `Question ${label}` });

describe("Preview", () => {
  test("S2-4: questions show and hide by the answers and by the test outlet; SKU of its assortment", async () => {
    const fake = server({ document: previewDraft(), revision: 3, saved_at: null }).on(
      `GET ${BASE}/outlets/${OUTLETS[0]?.id}/assortment`,
      () => json(200, []),
    );
    await open(fake);
    const preview = screen.getByRole("complementary", { name: "Preview" });
    expect(within(phone()).getByText("Visit")).toBeTruthy();
    // No outlet: «Applies to» is not judged yet.
    expect(within(phone()).getByText("Choose a test outlet to check «Applies to».")).toBeTruthy();
    expect(within(phone()).queryByText(/not offered at this outlet/)).toBeNull();
    expect(previewQuestion("Shelf ok?")).toBeTruthy();
    expect(previewQuestion("Reason")).toBeNull();
    expect(previewQuestion("Fridge ok?")).toBeNull();
    expect(
      within(phone()).getByText("Choose a test outlet to see the SKU of its assortment."),
    ).toBeTruthy();

    // An answer shows the question, another hides it.
    const shelf = previewQuestion("Shelf ok?") as HTMLElement;
    await userEvent.click(within(shelf).getByRole("radio", { name: "No" }));
    expect(previewQuestion("Reason")).toBeTruthy();
    await userEvent.click(within(shelf).getByRole("radio", { name: "Yes" }));
    expect(previewQuestion("Reason")).toBeNull();

    // A super outlet: no SKU lists; a hyper one: the question by format and the filtered SKU.
    await within(preview).findByRole("option", { name: "SHOP-1 · Shop SHOP-1" });
    await userEvent.selectOptions(select(preview, "Test outlet"), "SHOP-1 · Shop SHOP-1");
    expect(await within(phone()).findByText("No SKU of the list at this outlet.")).toBeTruthy();
    expect(within(phone()).getByText(/not offered at this outlet/)).toBeTruthy();
    expect(
      within(preview).getByText("Attributes: city: Warsaw · chain: A · format: super"),
    ).toBeTruthy();
    await userEvent.selectOptions(select(preview, "Test outlet"), "SHOP-2 · Shop SHOP-2");
    const acme = await within(phone()).findByRole("group", { name: "SKU Acme 1" });
    expect(within(phone()).queryByRole("group", { name: "SKU Other 2" })).toBeNull();
    expect(within(phone()).queryByText(/not offered/)).toBeNull();
    expect(previewQuestion("Fridge ok?")).toBeTruthy();
    expect(previewQuestion("Why?", acme)).toBeNull();
    await userEvent.click(
      within(previewQuestion("On shelf?", acme) as HTMLElement).getByRole("radio", { name: "No" }),
    );
    expect(previewQuestion("Why?", acme)).toBeTruthy();

    // The outlet search keeps the chosen one; clearing answers hides the dependent question.
    // The search goes to the server; the chosen outlet stays a choice.
    await userEvent.type(within(preview).getByLabelText("Search outlets"), "shop-1");
    await waitFor(() =>
      expect(optionTexts(select(preview, "Test outlet"))).toEqual([
        "No outlet: no attributes, no SKU",
        "SHOP-2 · Shop SHOP-2",
        "SHOP-1 · Shop SHOP-1",
      ]),
    );
    await userEvent.clear(within(preview).getByLabelText("Search outlets"));
    await userEvent.type(within(preview).getByLabelText("Search outlets"), "nothing");
    expect(await within(preview).findByText("No outlet matches the search.")).toBeTruthy();
    expect(optionTexts(select(preview, "Test outlet"))).toHaveLength(2);
    await userEvent.click(within(preview).getByRole("button", { name: "Clear answers" }));
    expect(previewQuestion("Why?", acme)).toBeNull();
    // Nothing of the preview is saved.
    expect(fake.calls().filter((c) => c.startsWith("PUT"))).toEqual([]);
  });

  test("the test outlet is searched on the server: one beyond the first page is found", async () => {
    const far = { ...outlet(9, "SHOP-1201", "hyper"), id: "0d000000-0000-4000-8000-000000001201" };
    const fake = server().on(`GET ${BASE}/outlets`, (request) =>
      new URL(request.url).searchParams.get("search")
        ? outletPage(request, [...OUTLETS, far])
        : outletPage(request, OUTLETS, 1201),
    );
    await open(fake);
    const preview = screen.getByRole("complementary", { name: "Preview" });
    expect(
      await within(preview).findByText("2 of 1201 outlets: search to find another."),
    ).toBeTruthy();
    expect(optionTexts(select(preview, "Test outlet"))).not.toContain("SHOP-1201 · Shop SHOP-1201");
    await userEvent.type(within(preview).getByLabelText("Search outlets"), "1201");
    await waitFor(() =>
      expect(optionTexts(select(preview, "Test outlet"))).toContain("SHOP-1201 · Shop SHOP-1201"),
    );
    await userEvent.selectOptions(select(preview, "Test outlet"), "SHOP-1201 · Shop SHOP-1201");
    expect(
      within(preview).getByText("Attributes: city: Warsaw · chain: A · format: hyper"),
    ).toBeTruthy();
    const searches = fake.requests
      .map((r) => new URL(r.url))
      .filter((u) => u.pathname === `${BASE}/outlets` && u.searchParams.has("search"))
      .map((u) => u.searchParams.get("search"));
    // Typing waits for a pause: one request, not one per key.
    expect(searches).toEqual(["1201"]);
  });

  test("a long assortment shows the first 20 SKU and how many more", async () => {
    const many = Array.from({ length: 22 }, (_, i) => ({
      ...product(1, "Acme"),
      id: `0e000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`,
      name: `Acme ${i + 1}`,
    }));
    const fake = server({ document: previewDraft(), revision: 3, saved_at: null }).on(
      `GET ${BASE}/outlets/${OUTLETS[1]?.id}/assortment`,
      () => json(200, [{ ...ASSORTMENT[0], products: many }]),
    );
    await open(fake);
    const preview = screen.getByRole("complementary", { name: "Preview" });
    await within(preview).findByRole("option", { name: "SHOP-2 · Shop SHOP-2" });
    await userEvent.selectOptions(select(preview, "Test outlet"), "SHOP-2 · Shop SHOP-2");
    expect(await within(phone()).findByText("and 2 more SKU (22 in all).")).toBeTruthy();
    expect(within(phone()).getAllByRole("group", { name: /^SKU / })).toHaveLength(20);
  });

  test("answers of every type; the template of the selected node", async () => {
    const d = draftDocument() as unknown as { templates: Record<string, unknown>[] };
    const block = (key: string, questions: Record<string, unknown>[]) => ({
      key,
      title: key,
      repeat: { mode: "single" },
      questions,
    });
    const answered = (q: string) => ({ q, op: "answered" });
    d.templates.push({
      key: "types",
      title: "Types",
      blocks: [
        block("all_types", [
          { key: "n", type: "number", label: "Count" },
          { key: "m", type: "money", label: "Price", hint: "With VAT" },
          { key: "d", type: "date", label: "Date" },
          { key: "s", type: "select", label: "Kind", options: [{ key: "a", label: "A" }] },
          { key: "ms", type: "multiselect", label: "Kinds", options: [{ key: "a", label: "A" }] },
          { key: "ph", type: "photo", label: "Photo" },
          { key: "dr", type: "daterange", label: "Period" },
          { key: "t", type: "text", label: "Note" },
          {
            key: "done",
            type: "boolean",
            label: "Done",
            visible_if: {
              all: ["n", "m", "d", "s", "ms", "ph", "dr", "t"].map(answered),
            },
          },
        ]),
      ],
    });
    const fake = server({ document: d as never, revision: 3, saved_at: null });
    await open(fake);
    await pick("Template Types");
    expect(within(phone()).getByText("Types")).toBeTruthy();
    expect(within(phone()).getByText("With VAT")).toBeTruthy();
    const p = within(phone());
    await userEvent.type(p.getByLabelText("Count"), "3");
    await userEvent.type(p.getByLabelText("Price"), "1.50");
    await userEvent.type(p.getByLabelText("Date"), "2026-10-20");
    await userEvent.selectOptions(p.getByLabelText("Kind"), "a");
    const kinds = p.getByRole("group", { name: "Kinds" });
    await userEvent.click(within(kinds).getByRole("checkbox", { name: "A" }));
    await userEvent.click(p.getByRole("button", { name: "Add a test photo" }));
    await userEvent.click(p.getByRole("button", { name: "Add a test photo" }));
    expect(p.getByText("2 photos")).toBeTruthy();
    await userEvent.type(p.getByLabelText("Period: from"), "2026-10-01");
    await userEvent.type(p.getByLabelText("Period: to"), "2026-10-02");
    expect(previewQuestion("Done")).toBeNull();
    await userEvent.type(p.getByLabelText("Note"), "ok");
    expect(previewQuestion("Done")).toBeTruthy();
    await userEvent.click(p.getByRole("button", { name: "Remove" }));
    expect(previewQuestion("Done")).toBeNull();
    await userEvent.click(within(kinds).getByRole("checkbox", { name: "A" }));
    await userEvent.clear(p.getByLabelText("Period: from"));
    await userEvent.clear(p.getByLabelText("Period: to"));
    expect(p.getByText("The camera opens on the phone.")).toBeTruthy();
    // Answers belong to the template: another template starts empty, and so does coming back.
    await pick("Template Visit");
    await pick("Template Types");
    expect((within(phone()).getByLabelText("Count") as HTMLInputElement).value).toBe("");
  });

  test("a draft whose condition the evaluator cannot read; no templates", async () => {
    const d = draftDocument() as unknown as { templates: { blocks: Record<string, unknown>[] }[] };
    const first = d.templates[0]?.blocks[0];
    if (first) first.visible_if = { all: 5 };
    await open(server({ document: d as never, revision: 3, saved_at: null }));
    expect(within(phone()).getByText(/cannot be evaluated/)).toBeTruthy();
    // The checks cannot read it either: a deletion does not warn.
    await pick("Question Fridge ok?");
    await userEvent.click(within(editor()).getByRole("button", { name: "Delete question" }));
    expect(screen.queryByRole("alert", { name: "Broken conditions" })).toBeNull();
  });

  test("no templates, no outlets", async () => {
    const fake = server({ document: null, revision: 0, saved_at: null }).on(
      `GET ${BASE}/outlets`,
      () => json(200, { total: 0, outlets: [] }),
    );
    await open(fake);
    expect(within(phone()).getByText("No template yet.")).toBeTruthy();
    expect(await screen.findByText(/The project has no outlets yet/)).toBeTruthy();
  });
});
