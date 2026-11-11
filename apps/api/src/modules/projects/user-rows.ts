// Meaning of the columns of a users file (task 4.3, ADR-0052). Pure: the people of the project,
// supervisors and cycles are checked later (users-import.ts). The file is read by the catalog
// reader (CSV or XLSX), the same as outlets and plan rules.
import { z } from "zod";
import { messages } from "../../i18n/index.ts";
import type { MembershipRole } from "../auth/index.ts";

/** Known columns in the order of the file template. Headers match ignoring case and spaces. */
export const USER_COLUMNS = ["email", "name", "role", "supervisor_email", "can_order"] as const;

export type UserColumn = (typeof USER_COLUMNS)[number];
type Column = UserColumn;

/** Codes of row errors of a users file; the admin shows them with the row number. */
export const USER_ROW_ERROR_CODES = [
  "required",
  "too_long",
  "invalid_email",
  "invalid_role",
  "duplicate_email",
  "supervisor_not_allowed",
  "invalid_value",
  "can_order_not_allowed",
  "unknown_supervisor",
  "cycle",
  "already_member",
  "other_client",
  "other_project",
  "shared_account",
  "self",
  "conflict",
] as const;

export type UserRowErrorCode = (typeof USER_ROW_ERROR_CODES)[number];

export interface UserRowError {
  row: number;
  /** Header of the column as written in the file; absent for an error of the whole row. */
  column?: string;
  code: UserRowErrorCode;
  message: string;
}

/** A row of the file. */
export interface UserRow {
  row: number;
  /** As written: a new account keeps its spelling; matched ignoring case. */
  email: string;
  name: string;
  role: MembershipRole;
  /** Lower case; `null` — no supervisor, `undefined` — the file has no such column: kept. */
  supervisorEmail: string | null | undefined;
  /**
   * «Может создавать заказы» (task O.9, ADR-0134): an empty cell — off; `undefined` — the file has
   * no such column: kept (off for a new member).
   */
  canOrder: boolean | undefined;
}

/** Table of a file as the catalog reader gives it; the header is row 1. */
export interface Table {
  header: string[];
  rows: { row: number; cells: string[] }[];
}

/** Why the whole file cannot be read; the message is safe to show. */
export class UsersFileError extends Error {}

/**
 * A pilot project has 10–100 staff. A new user costs about 100 ms (argon2id and the writes of two
 * pools), so 300 rows answer in about 30 s, inside the 60 s of the proxy (ADR-0052 п. 2); a bigger
 * team goes in several files.
 */
export const MAX_USER_ROWS = 300;

const MAX_EMAIL = 254;
const MAX_NAME = 200;

/** A header as the known columns are spelled: case and spaces ignored (as in catalog files). */
const normaliseHeader = (header: string) => header.trim().toLowerCase().replace(/\s+/g, "_");

/**
 * Roles by the way people write them: the code, the admin's label (`Field worker`) or Russian.
 * Platform admin is not a role of a project and is not given by a file.
 */
const ROLES = new Map<string, MembershipRole>(
  (
    [
      ["project_admin", ["project_admin", "администратор_проекта", "админ_проекта"]],
      ["observer", ["observer", "наблюдатель"]],
      ["supervisor", ["supervisor", "супервайзер", "супервизор"]],
      ["field_worker", ["field_worker", "полевой_сотрудник", "мерчандайзер"]],
    ] as const
  ).flatMap(([role, names]) => names.map((name) => [name, role] as const)),
);

const MOBILE: readonly MembershipRole[] = ["supervisor", "field_worker"];

const TRUE = new Set(["true", "1", "yes", "y", "да"]);
const FALSE = new Set(["false", "0", "no", "n", "нет", ""]);

const isEmail = (value: string) => z.email().safeParse(value).success;

const KNOWN = new Map<string, Column>(USER_COLUMNS.map((c) => [c, c]));
const REQUIRED: readonly Column[] = ["email", "name", "role"];

function mapColumns(header: string[]): Map<Column, number> {
  const known = new Map<Column, number>();
  header.forEach((raw, index) => {
    const column = KNOWN.get(normaliseHeader(raw));
    if (!column) return; // unknown columns (notes, phones) are allowed and ignored
    if (known.has(column)) {
      throw new UsersFileError(messages().file.columnTwice(raw.trim()));
    }
    known.set(column, index);
  });
  const missing = REQUIRED.filter((c) => !known.has(c));
  if (missing.length > 0) {
    throw new UsersFileError(messages().file.missingColumns(missing));
  }
  return known;
}

/**
 * Users of the file and the errors of its rows. A row with an error is skipped as a whole; the
 * other rows are imported. An email written in more than one row is an error in each of them: which
 * row is meant is not known. Throws `UsersFileError` if the header does not allow reading any row.
 */
export function userRows(table: Table): {
  users: UserRow[];
  errors: UserRowError[];
  /** Header of each column as written in the file, for the errors found later. */
  headers: Record<Column, string>;
} {
  if (table.rows.length > MAX_USER_ROWS) {
    throw new UsersFileError(messages().users.tooManyRows(MAX_USER_ROWS));
  }
  const columns = mapColumns(table.header);
  const headerOf = (c: Column) => table.header[columns.get(c) ?? -1]?.trim() ?? c;
  const users: UserRow[] = [];
  const errors: UserRowError[] = [];
  const rowsByEmail = new Map<string, number[]>();

  const m = messages();
  for (const { row, cells } of table.rows) {
    const rowErrors: UserRowError[] = [];
    const fail = (column: Column, code: UserRowErrorCode, message: string) =>
      rowErrors.push({ row, column: headerOf(column), code, message });
    const failed = (c: Column) => rowErrors.some((e) => e.column === headerOf(c));
    const cell = (c: Column, max: number): string => {
      const index = columns.get(c);
      const value = index === undefined ? "" : (cells[index] ?? "").trim();
      if (value.length > max) {
        fail(c, "too_long", m.file.tooLong(max));
        return "";
      }
      return value;
    };

    const email = cell("email", MAX_EMAIL);
    if (email === "") {
      if (!failed("email")) fail("email", "required", m.users.emailRequired);
    } else if (!isEmail(email)) fail("email", "invalid_email", m.users.notEmail);
    else
      rowsByEmail.set(email.toLowerCase(), [...(rowsByEmail.get(email.toLowerCase()) ?? []), row]);

    const name = cell("name", MAX_NAME);
    if (name === "" && !failed("name")) {
      fail("name", "required", m.users.nameRequired);
    }

    const roleText = cell("role", MAX_NAME);
    const role = ROLES.get(normaliseHeader(roleText));
    if (roleText === "") {
      if (!failed("role")) fail("role", "required", m.users.roleRequired);
    } else if (!role) {
      fail("role", "invalid_role", m.users.invalidRole);
    }

    let supervisorEmail: string | null | undefined;
    if (columns.has("supervisor_email")) {
      const value = cell("supervisor_email", MAX_EMAIL);
      supervisorEmail = value === "" ? null : value.toLowerCase();
      if (supervisorEmail !== null && !isEmail(value)) {
        fail("supervisor_email", "invalid_email", m.users.notEmail);
      } else if (supervisorEmail !== null && role && !MOBILE.includes(role)) {
        fail("supervisor_email", "supervisor_not_allowed", m.users.supervisorNotAllowed);
      } else if (supervisorEmail !== null && supervisorEmail === email.toLowerCase()) {
        fail("supervisor_email", "cycle", m.users.selfSupervisor);
      }
    }

    let canOrder: boolean | undefined;
    if (columns.has("can_order")) {
      const value = cell("can_order", MAX_NAME).toLowerCase();
      canOrder = TRUE.has(value) ? true : FALSE.has(value) ? false : undefined;
      if (canOrder === undefined) {
        if (!failed("can_order")) fail("can_order", "invalid_value", m.users.notYesNo);
      } else if (canOrder && role && role !== "field_worker") {
        fail("can_order", "can_order_not_allowed", m.users.canOrderNotAllowed);
      }
    }

    if (rowErrors.length > 0 || !role) errors.push(...rowErrors);
    else users.push({ row, email, name, role, supervisorEmail, canOrder });
  }

  // An email twice: neither row is imported.
  const duplicates = new Set(
    [...rowsByEmail].filter(([, rows]) => rows.length > 1).map(([email]) => email),
  );
  for (const [email, rows] of rowsByEmail) {
    if (!duplicates.has(email)) continue;
    for (const row of rows) {
      errors.push({
        row,
        column: headerOf("email"),
        code: "duplicate_email",
        message: m.users.duplicateEmail(rows),
      });
    }
  }
  errors.sort((a, b) => a.row - b.row);
  return {
    users: users.filter((u) => !duplicates.has(u.email.toLowerCase())),
    errors,
    headers: Object.fromEntries(USER_COLUMNS.map((c) => [c, headerOf(c)])) as Record<
      Column,
      string
    >,
  };
}
