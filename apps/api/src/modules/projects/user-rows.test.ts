// Columns of a users file (task 4.3, ADR-0052): header, required cells, roles, duplicates.
import { describe, expect, test } from "vitest";
import { MAX_USER_ROWS, UsersFileError, userRows } from "./user-rows.ts";

const table = (header: string[], ...rows: string[][]) => ({
  header,
  rows: rows.map((cells, i) => ({ row: i + 2, cells })),
});
const HEADER = ["Email", "Name", "Role", "Supervisor email"];

describe("userRows", () => {
  test("reads the known columns ignoring case, spaces and unknown columns", () => {
    const { users, errors, headers } = userRows(
      table(
        [...HEADER, "Phone"],
        ["Anna@Example.test", "Anna", "field_worker", "Boss@Example.test", "+48"],
        ["boss@example.test", "Boss", "Supervisor", "", ""],
        ["olga@example.test", "Olga", "Полевой сотрудник", "boss@example.test", ""],
        ["pa2@example.test", "Pa", "project admin", "", ""],
      ),
    );
    expect(errors).toEqual([]);
    expect(headers.supervisor_email).toBe("Supervisor email");
    expect(users).toEqual([
      {
        row: 2,
        email: "Anna@Example.test",
        name: "Anna",
        role: "field_worker",
        supervisorEmail: "boss@example.test",
      },
      {
        row: 3,
        email: "boss@example.test",
        name: "Boss",
        role: "supervisor",
        supervisorEmail: null,
      },
      {
        row: 4,
        email: "olga@example.test",
        name: "Olga",
        role: "field_worker",
        supervisorEmail: "boss@example.test",
      },
      {
        row: 5,
        email: "pa2@example.test",
        name: "Pa",
        role: "project_admin",
        supervisorEmail: null,
      },
    ]);
  });

  test("without the supervisor column the supervisor is not given", () => {
    const { users } = userRows(
      table(["email", "name", "role"], ["a@example.test", "A", "observer"]),
    );
    expect(users[0]?.supervisorEmail).toBeUndefined();
  });

  test("errors by row and column; a row with an error is skipped", () => {
    const long = "x".repeat(201);
    const { users, errors } = userRows(
      table(
        HEADER,
        ["", "No email", "field_worker", ""],
        ["not-an-email", "Bad", "field_worker", ""],
        ["a@example.test", "", "", ""],
        ["b@example.test", "B", "platform_admin", ""],
        ["c@example.test", long, long, ""],
        ["d@example.test", "D", "observer", "boss@example.test"],
        ["e@example.test", "E", "field_worker", "E@example.test"],
        ["f@example.test", "F", "field_worker", "boss"],
        ["ok@example.test", "Ok", "field_worker", ""],
      ),
    );
    expect(users.map((u) => u.email)).toEqual(["ok@example.test"]);
    expect(errors.map((e) => [e.row, e.column, e.code])).toEqual([
      [2, "Email", "required"],
      [3, "Email", "invalid_email"],
      [4, "Name", "required"],
      [4, "Role", "required"],
      [5, "Role", "invalid_role"],
      [6, "Name", "too_long"],
      [6, "Role", "too_long"],
      [7, "Supervisor email", "supervisor_not_allowed"],
      [8, "Supervisor email", "cycle"],
      [9, "Supervisor email", "invalid_email"],
    ]);
  });

  test("an email in two rows is an error in both, ignoring case", () => {
    const { users, errors } = userRows(
      table(
        HEADER,
        ["a@example.test", "A", "field_worker", ""],
        ["b@example.test", "B", "field_worker", ""],
        ["A@Example.test", "A2", "supervisor", ""],
      ),
    );
    expect(users.map((u) => u.email)).toEqual(["b@example.test"]);
    expect(errors).toEqual([
      expect.objectContaining({
        row: 2,
        code: "duplicate_email",
        message: expect.stringContaining("2, 4"),
      }),
      expect.objectContaining({ row: 4, code: "duplicate_email" }),
    ]);
  });

  test("the whole file is refused for a missing or repeated column and too many rows", () => {
    expect(() => userRows(table(["email", "name"]))).toThrow(
      new UsersFileError("Required columns are missing: role"),
    );
    expect(() => userRows(table(["email", "name", "role", "E-mail", "email"]))).toThrow(
      UsersFileError,
    );
    const many = Array.from({ length: MAX_USER_ROWS + 1 }, (_, i) => [
      `u${i}@example.test`,
      "U",
      "field_worker",
    ]);
    expect(() => userRows(table(["email", "name", "role"], ...many))).toThrow(
      `at most ${MAX_USER_ROWS} users`,
    );
  });

  test("can_order (task O.9): yes and no in any spelling, empty — no, only a field worker", () => {
    const { users, errors, headers } = userRows(
      table(
        ["email", "name", "role", "Can order"],
        ["a@example.test", "A", "field_worker", "Yes"],
        ["b@example.test", "B", "field_worker", "да"],
        ["c@example.test", "C", "field_worker", ""],
        ["d@example.test", "D", "field_worker", "0"],
        ["e@example.test", "E", "field_worker", "maybe"],
        ["f@example.test", "F", "supervisor", "yes"],
        ["g@example.test", "G", "supervisor", "нет"],
      ),
    );
    expect(headers.can_order).toBe("Can order");
    expect(users.map((u) => [u.email, u.canOrder])).toEqual([
      ["a@example.test", true],
      ["b@example.test", true],
      ["c@example.test", false],
      ["d@example.test", false],
      ["g@example.test", false],
    ]);
    expect(errors).toEqual([
      expect.objectContaining({ row: 6, column: "Can order", code: "invalid_value" }),
      expect.objectContaining({ row: 7, column: "Can order", code: "can_order_not_allowed" }),
    ]);
    const without = userRows(table(["email", "name", "role"], ["a@example.test", "A", "observer"]));
    expect(without.users[0]?.canOrder).toBeUndefined();
  });
});
