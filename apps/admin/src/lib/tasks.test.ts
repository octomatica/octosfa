// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import { ApiError, cannotReach } from "./errors";
import {
  createRequest,
  defaultAssignee,
  EXAMPLE_PHOTO_MAX_BYTES,
  editRequest,
  hasErrors,
  isChangeable,
  personText,
  TASK_DESCRIPTION_MAX,
  TASK_OUTLETS_MAX,
  type TaskFormValues,
  type TaskTargetOutlet,
  taskFormErrors,
  validateTaskEdit,
  validateTaskForm,
} from "./tasks";

const schemas = parse(
  readFileSync(new URL("../../../../contracts/openapi/admin.yaml", import.meta.url), "utf8"),
).components.schemas;

const ANNA = "0c000000-0000-4000-8000-000000000005";
const BOB = "0c000000-0000-4000-8000-000000000006";

const outlet = (n: number, assignees: string[] = []): TaskTargetOutlet => ({
  id: `0d000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  external_code: `SHOP-${n}`,
  name: `Shop ${n}`,
  address: null,
  city: null,
  assignee_ids: assignees,
});

const values = (overrides: Partial<TaskFormValues> = {}): TaskFormValues => ({
  items: [{ outlet: outlet(1, [ANNA]), assigneeId: ANNA }],
  dueDate: "2026-10-21",
  description: "Photograph the new display",
  photoRequired: true,
  photo: null,
  ...overrides,
});

const jpeg = (size: number, type = "image/jpeg") =>
  new File([new Uint8Array(size)], "example.jpg", { type });

describe("limits", () => {
  test("mirror TaskCreateInput of admin.yaml", () => {
    const input = schemas.TaskCreateInput.properties;
    expect(input.description.maxLength).toBe(TASK_DESCRIPTION_MAX);
    expect(input.items.maxItems).toBe(TASK_OUTLETS_MAX);
    // base64 of 2 MB, rounded up to whole groups of 4.
    expect(input.example_photo.properties.content_base64.maxLength).toBe(
      Math.ceil(EXAMPLE_PHOTO_MAX_BYTES / 3) * 4,
    );
  });
});

describe("defaultAssignee", () => {
  test("the first assignee of the outlet the user may set tasks to", () => {
    const people = [{ id: BOB }];
    expect(defaultAssignee(outlet(1, [ANNA, BOB]), people)).toBe(BOB);
    expect(defaultAssignee(outlet(1, [ANNA, BOB]), [{ id: ANNA }, { id: BOB }])).toBe(ANNA);
    expect(defaultAssignee(outlet(1, [ANNA]), people)).toBe("");
    expect(defaultAssignee(outlet(1), people)).toBe("");
  });
});

describe("validateTaskForm", () => {
  test("a complete form passes", () => {
    expect(hasErrors(validateTaskForm(values(), "2026-10-21"))).toBe(false);
  });

  test("no outlets, a row without assignee, a past date, blank text", () => {
    expect(validateTaskForm(values({ items: [] }), "2026-10-21").outlets).toBe(
      "Add at least one outlet",
    );
    const errors = validateTaskForm(
      values({
        items: [
          { outlet: outlet(1), assigneeId: ANNA },
          { outlet: outlet(2), assigneeId: "" },
        ],
        dueDate: "2026-10-20",
        description: "   ",
      }),
      "2026-10-21",
    );
    expect(errors).toEqual({
      items: { 1: "Choose who does the task" },
      dueDate: "The due date must not be before today",
      description: "Describe the task",
    });
    expect(hasErrors(errors)).toBe(true);
    expect(hasErrors({ items: {} })).toBe(false);
  });

  test("too many outlets, too long text, no date", () => {
    const many = Array.from({ length: TASK_OUTLETS_MAX + 1 }, (_, i) => ({
      outlet: outlet(i),
      assigneeId: ANNA,
    }));
    expect(validateTaskForm(values({ items: many }), "2026-10-21").outlets).toBe(
      `At most ${TASK_OUTLETS_MAX} outlets at once`,
    );
    expect(
      validateTaskForm(values({ description: "x".repeat(TASK_DESCRIPTION_MAX + 1) }), "2026-10-21")
        .description,
    ).toBe(`At most ${TASK_DESCRIPTION_MAX} characters`);
    expect(validateTaskForm(values({ dueDate: "" }), "2026-10-21").dueDate).toBe(
      "Choose the due date",
    );
  });

  test("the example photo: JPEG up to 2 MB", () => {
    expect(validateTaskForm(values({ photo: jpeg(1000) }), "2026-10-21").photo).toBeUndefined();
    expect(validateTaskForm(values({ photo: jpeg(10, "image/png") }), "2026-10-21").photo).toBe(
      "The example photo must be a JPEG file",
    );
    expect(
      validateTaskForm(values({ photo: jpeg(EXAMPLE_PHOTO_MAX_BYTES + 1) }), "2026-10-21").photo,
    ).toBe("The photo must be at most 2 MB");
  });
});

describe("requests", () => {
  test("create: one item per outlet, trimmed text, the photo as base64 or null", () => {
    const v = values({
      items: [
        { outlet: outlet(1), assigneeId: ANNA },
        { outlet: outlet(2), assigneeId: BOB },
      ],
      description: "  Photograph the new display \n",
    });
    expect(createRequest(v, "/9j/")).toEqual({
      items: [
        { outlet_id: outlet(1).id, assignee_id: ANNA },
        { outlet_id: outlet(2).id, assignee_id: BOB },
      ],
      due_date: "2026-10-21",
      description: "Photograph the new display",
      photo_required: true,
      example_photo: { content_base64: "/9j/" },
    });
    expect(createRequest(v, undefined).example_photo).toBeNull();
  });

  test("edit: only what changed", () => {
    const task = { description: "Old text", due_date: "2026-10-21" };
    expect(editRequest(task, { description: "Old text ", dueDate: "2026-10-21" })).toBeUndefined();
    expect(editRequest(task, { description: "New text", dueDate: "2026-10-21" })).toEqual({
      description: "New text",
    });
    expect(editRequest(task, { description: "Old text", dueDate: "2026-10-23" })).toEqual({
      due_date: "2026-10-23",
    });
  });

  test("an overdue task keeps its date when the check gets no «today»", () => {
    expect(validateTaskEdit({ description: "x", dueDate: "2026-10-01" }, "")).toEqual({});
  });
});

describe("taskFormErrors", () => {
  test("a refused item goes to its row", () => {
    expect(
      taskFormErrors(
        new ApiError(400, "body/items/1/assignee_id must be an active field worker or supervisor"),
      ),
    ).toEqual({ items: { 1: "Not an active field worker or supervisor" } });
    expect(
      taskFormErrors(new ApiError(400, "body/items/0/outlet_id must be an active outlet")),
    ).toEqual({ items: { 0: "Not an active outlet of the project" } });
    expect(
      taskFormErrors(
        new ApiError(400, "body/items/2/outlet_id repeats an outlet and assignee of the request"),
      ),
    ).toEqual({ items: { 2: "This outlet and assignee are already in the list" } });
  });

  test("fields, rights, a closed task, the network", () => {
    expect(taskFormErrors(new ApiError(400, "body/due_date must not be before today"))).toEqual({
      dueDate: "The due date must not be before today",
    });
    expect(taskFormErrors(new ApiError(400, "body/description must not be blank"))).toEqual({
      description: "Describe the task",
    });
    expect(taskFormErrors(new ApiError(400, "body/example_photo must be a JPEG file"))).toEqual({
      photo: "The example photo must be a JPEG file",
    });
    expect(taskFormErrors(new ApiError(400, "body/example_photo must be at most 2 MB"))).toEqual({
      photo: "The photo must be at most 2 MB",
    });
    expect(taskFormErrors(new ApiError(403, "No access"))).toEqual({
      form: "You may set tasks only to your team.",
    });
    expect(taskFormErrors(new ApiError(403, "No access"), "change")).toEqual({
      form: "You may change only the tasks you set and those of your team.",
    });
    expect(taskFormErrors(new ApiError(409, "The task is done or cancelled"))).toEqual({
      form: "The task is done or cancelled: it cannot be changed.",
    });
    expect(taskFormErrors(new ApiError(503, "No storage"))).toEqual({ form: "No storage" });
    expect(taskFormErrors(new TypeError("fetch failed"))).toEqual({ form: cannotReach() });
  });
});

test("isChangeable and personText", () => {
  expect(isChangeable({ status: "open" })).toBe(true);
  expect(isChangeable({ status: "expired" })).toBe(true);
  expect(isChangeable({ status: "done" })).toBe(false);
  expect(isChangeable({ status: "cancelled" })).toBe(false);
  expect(personText({ name: null })).toBe("Not a project member");
  expect(personText({ name: "Anna" })).toBe("Anna");
});
