// Users of a project in the admin (task 4.4, ADR-0051): checks of the user form, filters of the
// list, a refused request next to its field. Limits mirror `CreateUserRequestInput` in admin.yaml
// (users.test.ts compares them); the API stays the authority.
import type { components } from "@sfa/api-client";
import { t } from "@/i18n";
import { ApiError, cannotReach } from "./errors";

export type ProjectUser = components["schemas"]["ProjectUser"];
export type UserRole = ProjectUser["role"];
export type ProjectUserDevice = components["schemas"]["ProjectUserDevice"];

export const EMAIL_MAX_LENGTH = 254;
export const USER_NAME_MAX_LENGTH = 200;

/** Roles a Project admin gives, in the order of the role field. */
export const USER_ROLES: readonly UserRole[] = [
  "field_worker",
  "supervisor",
  "observer",
  "project_admin",
];

/** «Can create orders» is a flag of a field worker only (RFC-7, ADR-0127 п. 3, ADR-0134). */
export const canTakeOrders = (role: UserRole) => role === "field_worker";

/** Only a field worker or a supervisor reports to a supervisor (ADR-0051 п. 5). */
export const hasSupervisor = (role: UserRole) => role === "field_worker" || role === "supervisor";

export interface UserFormValues {
  email: string;
  name: string;
  role: UserRole;
  /** Id of the supervisor; empty — none. */
  supervisorId: string;
  /** «Can create orders»; sent only for a field worker. */
  canOrder: boolean;
}

export type UserFormErrors = Partial<
  Record<"email" | "name" | "supervisorId" | "canOrder" | "form", string>
>;

/** Same shape the API checks first; whether the mailbox exists nobody checks. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What is wrong with the form; empty — nothing. `email` is checked only when creating. */
export function validateUserForm(values: UserFormValues, creating: boolean): UserFormErrors {
  const errors: UserFormErrors = {};
  const texts = t();
  const e = texts.users.errors;
  const email = values.email.trim();
  if (creating) {
    if (email === "") errors.email = e.emailRequired;
    else if (email.length > EMAIL_MAX_LENGTH) errors.email = e.emailTooLong(EMAIL_MAX_LENGTH);
    else if (!EMAIL_SHAPE.test(email)) errors.email = e.notEmail;
  }
  const name = values.name.trim();
  if (name === "") errors.name = texts.validation.nameRequired;
  else if (name.length > USER_NAME_MAX_LENGTH)
    errors.name = texts.validation.nameTooLong(USER_NAME_MAX_LENGTH);
  return errors;
}

/** Body of `POST /users`: the supervisor only for a role that has one. */
export function createRequest(values: UserFormValues) {
  return {
    email: values.email.trim(),
    name: values.name.trim(),
    role: values.role,
    supervisor_id: hasSupervisor(values.role) && values.supervisorId ? values.supervisorId : null,
    can_order: canTakeOrders(values.role) && values.canOrder,
  };
}

/** Body of `PATCH /users/{id}`: only what differs from `user`; `undefined` — nothing changed. */
export function updateRequest(user: ProjectUser, values: UserFormValues) {
  const body: {
    name?: string;
    role?: UserRole;
    supervisor_id?: string | null;
    can_order?: boolean;
  } = {};
  const name = values.name.trim();
  if (name !== user.name) body.name = name;
  if (values.role !== user.role) body.role = values.role;
  const supervisor = hasSupervisor(values.role) && values.supervisorId ? values.supervisorId : null;
  // A role without a supervisor clears it on the server; sending it too would be refused.
  if (supervisor !== user.supervisor_id && hasSupervisor(values.role))
    body.supervisor_id = supervisor;
  // Another role turns the flag off on the server; sending `true` with it would be refused.
  if (canTakeOrders(values.role) && values.canOrder !== user.can_order)
    body.can_order = values.canOrder;
  return Object.keys(body).length > 0 ? body : undefined;
}

/**
 * A refused create or change next to its field: the API names the supervisor field in its message
 * (`body/supervisor_id …`), any other 409 of a create is about the email. Editing has no email field:
 * a refusal about the account (e.g. a new role for a member of another project) goes to the form.
 */
export function userFormErrors(err: unknown, creating = true): UserFormErrors {
  if (!(err instanceof ApiError)) return { form: cannotReach() };
  const field = /^body\/(email|name|supervisor_id|can_order)\s+(.*)$/s.exec(err.message);
  if (field) {
    const key =
      field[1] === "supervisor_id"
        ? "supervisorId"
        : field[1] === "can_order"
          ? "canOrder"
          : (field[1] as "email" | "name");
    if (key !== "email" || creating) return { [key]: field[2] };
  }
  if (!creating) return { form: err.message.replace(/^body\/email\s+/, "") };
  // Creating refuses with 409 only about the email (a member already, another client, another
  // project): by status, the text is in the user's language (ADR-0094 п. 6).
  if (err.status === 409) return { email: err.message };
  return { form: err.message };
}

export interface UserFilter {
  /** Name or email, any case. */
  search: string;
  role: UserRole | "";
  /** A supervisor's id, `none` — without one, empty — any. */
  supervisor: string;
  status: "active" | "deactivated" | "";
}

export const NO_FILTER: UserFilter = { search: "", role: "", supervisor: "", status: "" };

/**
 * The users of the filter. The whole project is one list (up to ~1000 members): it also names the
 * supervisors and fills the card, so filtering here saves a request per filter.
 */
export function filterUsers(users: readonly ProjectUser[], f: UserFilter): ProjectUser[] {
  const search = f.search.trim().toLowerCase();
  return users.filter(
    (u) =>
      (search === "" ||
        u.name.toLowerCase().includes(search) ||
        u.email.toLowerCase().includes(search)) &&
      (f.role === "" || u.role === f.role) &&
      (f.supervisor === "" ||
        (f.supervisor === "none" ? u.supervisor_id === null : u.supervisor_id === f.supervisor)) &&
      (f.status === "" || (f.status === "active") === (u.deactivated_at === null)),
  );
}

/** Supervisors of the project to choose from: active ones, and `keep` (the current one) anyway. */
export function supervisorOptions(
  users: readonly ProjectUser[],
  exclude?: string,
  keep?: string | null,
): ProjectUser[] {
  return users.filter(
    (u) =>
      u.role === "supervisor" && u.id !== exclude && (u.deactivated_at === null || u.id === keep),
  );
}

/** «Active», or «Deactivated» with how long the phone still uploads (ADR-0038). */
export function statusText(user: ProjectUser, now = Date.now()): string {
  const u = t().users;
  if (user.deactivated_at === null) return u.active;
  if (user.upload_until && Date.parse(user.upload_until) > now) return u.deactivatedUploads;
  return u.deactivated;
}

/** «Moved 2 direct reports to Anna» after a supervisor stopped being one (ADR-0051 п. 6). */
export function movedReportsText(
  moved: readonly string[],
  supervisorName: string | undefined,
): string | undefined {
  if (moved.length === 0) return undefined;
  const u = t().users;
  return supervisorName ? u.movedTo(moved.length, supervisorName) : u.noSupervisorNow(moved.length);
}
