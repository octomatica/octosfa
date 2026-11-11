// The user import file on the admin side (task 4.4, ADR-0052): the template to download and the
// file of passwords the admin saves right after an import. The server keeps no passwords: this file
// is built in the browser from the response and is the only copy.
import type { components } from "@sfa/api-client";
import { csvText, type Template } from "./outlet-file";

export type ImportedCredential = components["schemas"]["ImportedUsers"]["credentials"][number];

/** Columns of the import, as `ImportUsersRequest` in admin.yaml lists them (the test compares). */
export const USER_TEMPLATE_COLUMNS = [
  "email",
  "name",
  "role",
  "supervisor_email",
  "can_order",
] as const;

const USER_EXAMPLE_ROWS = [
  ["anna.supervisor@example.com", "Anna Nowak", "supervisor", "", ""],
  [
    "piotr.field@example.com",
    "Piotr Kowalski",
    "field_worker",
    "anna.supervisor@example.com",
    "yes",
  ],
];

export const USER_TEMPLATE: Template = {
  fileName: "users-template.csv",
  csv: () => csvText([USER_TEMPLATE_COLUMNS, ...USER_EXAMPLE_ROWS]),
};

/**
 * A cell Excel would read as a formula (`=`, `+`, `-`, `@`, tab, CR at the start) gets a leading
 * apostrophe: names and emails come from a client's file and are opened in Excel again.
 */
const plainCell = (value: string) => (/^[=+\-@\t\r]/.test(value) ? `'${value}` : value);

/** CSV of the passwords of an import: the row of the file, email, name, password. */
export function credentialsCsv(credentials: readonly ImportedCredential[]): string {
  return csvText([
    ["row", "email", "name", "password"],
    ...credentials.map((c) => [String(c.row), plainCell(c.email), plainCell(c.name), c.password]),
  ]);
}

/** `user-passwords-2026-10-21-1430.csv`: a second import the same day does not overwrite the first. */
export function credentialsFileName(at: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  return `user-passwords-${date}-${pad(at.getHours())}${pad(at.getMinutes())}.csv`;
}
