// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import { ApiError, cannotReach } from "./errors";
import {
  createRequest,
  EMAIL_MAX_LENGTH,
  filterUsers,
  movedReportsText,
  NO_FILTER,
  type ProjectUser,
  statusText,
  supervisorOptions,
  USER_NAME_MAX_LENGTH,
  USER_ROLES,
  updateRequest,
  userFormErrors,
  validateUserForm,
} from "./users";

const schemas = parse(
  readFileSync(new URL("../../../../contracts/openapi/admin.yaml", import.meta.url), "utf8"),
).components.schemas;

const user = (id: string, overrides: Partial<ProjectUser> = {}): ProjectUser => ({
  id,
  email: `${id}@example.test`,
  name: `User ${id}`,
  role: "field_worker",
  supervisor_id: null,
  can_order: false,
  deactivated_at: null,
  upload_until: null,
  created_at: "2026-10-21T08:00:00.000Z",
  ...overrides,
});

describe("form rules", () => {
  test("limits and roles are those of CreateUserRequestInput", () => {
    const create = schemas.CreateUserRequestInput.properties;
    expect(create.email.maxLength).toBe(EMAIL_MAX_LENGTH);
    expect(create.name.maxLength).toBe(USER_NAME_MAX_LENGTH);
    expect([...USER_ROLES].sort()).toEqual([...create.role.enum].sort());
  });

  test("email only when adding; name required and limited", () => {
    const values = {
      email: "",
      name: " ",
      role: "field_worker" as const,
      canOrder: false,
      supervisorId: "",
    };
    expect(validateUserForm(values, true)).toEqual({
      email: "Email is required",
      name: "Name is required",
    });
    expect(validateUserForm(values, false)).toEqual({ name: "Name is required" });
    expect(validateUserForm({ ...values, email: "nope", name: "A" }, true)).toEqual({
      email: "Not an email address",
    });
    expect(
      validateUserForm({ ...values, email: `${"a".repeat(250)}@b.cd`, name: "A" }, true).email,
    ).toMatch(/at most 254/);
    expect(validateUserForm({ ...values, name: "x".repeat(201) }, false).name).toMatch(
      /at most 200/,
    );
    expect(validateUserForm({ ...values, email: "a@b.cd", name: "A" }, true)).toEqual({});
  });
});

describe("requests", () => {
  test("create: trimmed, a supervisor only for a field worker or supervisor", () => {
    expect(
      createRequest({
        email: " a@b.cd ",
        name: " Ann ",
        role: "field_worker",
        canOrder: false,
        supervisorId: "s",
      }),
    ).toEqual({
      email: "a@b.cd",
      name: "Ann",
      role: "field_worker",
      supervisor_id: "s",
      can_order: false,
    });
    expect(
      createRequest({
        email: "a@b.cd",
        name: "Ann",
        role: "observer",
        canOrder: false,
        supervisorId: "s",
      }).supervisor_id,
    ).toBeNull();
    expect(
      createRequest({
        email: "a@b.cd",
        name: "Ann",
        role: "supervisor",
        canOrder: false,
        supervisorId: "",
      }).supervisor_id,
    ).toBeNull();
  });

  test("update: only what differs", () => {
    const u = user("u", { supervisor_id: "s1" });
    const same = {
      email: u.email,
      name: u.name,
      role: u.role,
      canOrder: false,
      supervisorId: "s1",
    };
    expect(updateRequest(u, same)).toBeUndefined();
    expect(updateRequest(u, { ...same, name: " New " })).toEqual({ name: "New" });
    expect(updateRequest(u, { ...same, canOrder: false, supervisorId: "" })).toEqual({
      supervisor_id: null,
    });
    expect(updateRequest(u, { ...same, canOrder: false, supervisorId: "s2" })).toEqual({
      supervisor_id: "s2",
    });
    // A role without a supervisor: the server clears it, the request does not send it.
    expect(updateRequest(u, { ...same, role: "observer" })).toEqual({ role: "observer" });
    expect(
      updateRequest(user("o", { role: "observer" }), {
        email: "",
        name: "User o",
        role: "field_worker",
        canOrder: false,
        supervisorId: "s1",
      }),
    ).toEqual({ role: "field_worker", supervisor_id: "s1" });
  });

  test("editing has no email field: an account refusal goes to the form", () => {
    const one =
      "This user cannot get this role here: a field worker or supervisor is a member of exactly one project";
    expect(userFormErrors(new ApiError(409, one), false)).toEqual({ form: one });
    expect(userFormErrors(new ApiError(400, "body/email Invalid"), false)).toEqual({
      form: "Invalid",
    });
    expect(userFormErrors(new ApiError(400, "body/name Too big"), false)).toEqual({
      name: "Too big",
    });
  });

  test("can_order: only a field worker sends it; a change of the flag alone is a change", () => {
    expect(
      createRequest({
        email: "a@b.cd",
        name: "Ann",
        role: "field_worker",
        supervisorId: "",
        canOrder: true,
      }).can_order,
    ).toBe(true);
    expect(
      createRequest({
        email: "a@b.cd",
        name: "Ann",
        role: "supervisor",
        supervisorId: "",
        canOrder: true,
      }).can_order,
    ).toBe(false);
    const u = user("w", { can_order: true });
    const same = { email: u.email, name: u.name, role: u.role, supervisorId: "", canOrder: true };
    expect(updateRequest(u, same)).toBeUndefined();
    expect(updateRequest(u, { ...same, canOrder: false })).toEqual({ can_order: false });
    // Another role: the server turns the flag off; the request does not send it.
    expect(updateRequest(u, { ...same, role: "supervisor" })).toEqual({ role: "supervisor" });
    expect(updateRequest(u, { ...same, role: "supervisor", canOrder: false })).toEqual({
      role: "supervisor",
    });
  });

  test("a refusal goes next to its field", () => {
    expect(userFormErrors(new Error("offline"))).toEqual({ form: cannotReach() });
    expect(
      userFormErrors(
        new ApiError(409, "body/supervisor_id Cycle in the org structure: this supervisor reports"),
      ),
    ).toEqual({ supervisorId: "Cycle in the org structure: this supervisor reports" });
    expect(
      userFormErrors(new ApiError(400, "body/can_order Only a field worker creates orders")),
    ).toEqual({ canOrder: "Only a field worker creates orders" });
    expect(userFormErrors(new ApiError(400, "body/email Invalid email address"))).toEqual({
      email: "Invalid email address",
    });
    expect(userFormErrors(new ApiError(400, "body/name Too big"))).toEqual({ name: "Too big" });
    const taken = "This user is already a member of the project";
    expect(userFormErrors(new ApiError(409, taken))).toEqual({ email: taken });
    const other = "This email belongs to a user of another client: only Platform admin adds them";
    expect(userFormErrors(new ApiError(409, other))).toEqual({ email: other });
    const russian = "Этот пользователь уже участник проекта";
    expect(userFormErrors(new ApiError(409, russian))).toEqual({ email: russian });
  });
});

describe("list", () => {
  const users = [
    user("sup", { role: "supervisor", name: "Sam Super" }),
    user("w1", { supervisor_id: "sup", name: "Ann Field" }),
    user("w2", { deactivated_at: "2026-10-20T08:00:00.000Z", email: "bob@shop.test" }),
    user("old", { role: "supervisor", deactivated_at: "2026-10-20T08:00:00.000Z" }),
    user("pa", { role: "project_admin" }),
  ];
  const ids = (list: ProjectUser[]) => list.map((u) => u.id);

  test("filters by search, role, supervisor and status", () => {
    expect(ids(filterUsers(users, NO_FILTER))).toEqual(["sup", "w1", "w2", "old", "pa"]);
    expect(ids(filterUsers(users, { ...NO_FILTER, search: "ANN" }))).toEqual(["w1"]);
    expect(ids(filterUsers(users, { ...NO_FILTER, search: "shop.test" }))).toEqual(["w2"]);
    expect(ids(filterUsers(users, { ...NO_FILTER, role: "supervisor" }))).toEqual(["sup", "old"]);
    expect(ids(filterUsers(users, { ...NO_FILTER, supervisor: "sup" }))).toEqual(["w1"]);
    expect(ids(filterUsers(users, { ...NO_FILTER, supervisor: "none" }))).toHaveLength(4);
    expect(ids(filterUsers(users, { ...NO_FILTER, status: "deactivated" }))).toEqual(["w2", "old"]);
    expect(ids(filterUsers(users, { ...NO_FILTER, status: "active" }))).toEqual([
      "sup",
      "w1",
      "pa",
    ]);
  });

  test("supervisors to choose: active ones, not the user, the current one anyway", () => {
    expect(ids(supervisorOptions(users))).toEqual(["sup"]);
    expect(ids(supervisorOptions(users, "sup"))).toEqual([]);
    expect(ids(supervisorOptions(users, "w1", "old"))).toEqual(["sup", "old"]);
  });

  test("status: active, deactivated, still uploading", () => {
    const now = Date.parse("2026-10-21T08:00:00.000Z");
    expect(statusText(user("a"), now)).toBe("Active");
    const off = { deactivated_at: "2026-10-20T08:00:00.000Z" };
    expect(statusText(user("b", off), now)).toBe("Deactivated");
    expect(statusText(user("c", { ...off, upload_until: "2026-10-27T08:00:00.000Z" }), now)).toBe(
      "Deactivated (uploads)",
    );
  });

  test("moved reports of a former supervisor", () => {
    expect(movedReportsText([], "Ann")).toBeUndefined();
    expect(movedReportsText(["a"], "Ann")).toBe("1 direct report moved to Ann.");
    expect(movedReportsText(["a", "b"], undefined)).toBe(
      "2 direct reports now have no supervisor.",
    );
    expect(movedReportsText(["a"], undefined)).toBe("1 direct report now has no supervisor.");
  });
});
