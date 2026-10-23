// Who talks to whom (ADR-0100 п. 4, ADR-0102 п. 2) on a small org: two supervisors under a third,
// their field workers, the Project admin, the observer and a deactivated worker.
import { describe, expect, test } from "vitest";
import { contacts, makesGroups, mayAddToGroup, mayTalk, Org, type Person } from "./rules.ts";

const person = (
  id: string,
  role: Person["role"],
  supervisorId: string | null = null,
  deactivated = false,
): Person => ({ id, name: id, role, supervisorId, deactivated });

const org = new Org([
  person("admin", "project_admin"),
  person("observer", "observer"),
  person("head", "supervisor"),
  person("s1", "supervisor", "head"),
  person("s2", "supervisor", "head"),
  person("w1", "field_worker", "s1"),
  person("w1b", "field_worker", "s1"),
  person("w2", "field_worker", "s2"),
  person("gone", "field_worker", "s1", true),
  person("loner", "field_worker"),
]);

describe("mayTalk", () => {
  test.each([
    ["w1", "s1", true],
    ["w1", "w1b", true],
    ["w1", "admin", true],
    ["w1", "head", true],
    ["s1", "s2", true],
    ["w1", "w2", false],
    ["w1", "s2", false],
    ["w1", "observer", false],
    ["admin", "observer", false],
    ["w1", "gone", false],
    ["w1", "w1", false],
    ["w1", "nobody", false],
    ["loner", "w1", false],
    ["loner", "admin", true],
  ])("%s and %s: %s", (a, b, expected) => {
    expect(mayTalk(org, a, b)).toBe(expected);
    expect(mayTalk(org, b, a)).toBe(expected);
  });

  test("a loop in broken data does not hang", () => {
    const loop = new Org([person("a", "supervisor", "b"), person("b", "supervisor", "a")]);
    expect(loop.isAbove("c", "a")).toBe(false);
    expect(mayTalk(loop, "a", "b")).toBe(true);
  });
});

test("contacts follow mayTalk", () => {
  expect(contacts(org, "w1").map((p) => p.id)).toEqual(["admin", "head", "s1", "w1b"]);
  expect(contacts(org, "s1").map((p) => p.id)).toEqual(["admin", "head", "s2", "w1", "w1b"]);
});

describe("groups", () => {
  test("a supervisor and the Project admin make them, active only", () => {
    expect(makesGroups(org.get("s1"))).toBe(true);
    expect(makesGroups(org.get("admin"))).toBe(true);
    expect(makesGroups(org.get("w1"))).toBe(false);
    expect(makesGroups(org.get("observer"))).toBe(false);
    expect(makesGroups(undefined)).toBe(false);
    expect(makesGroups({ ...person("x", "supervisor"), deactivated: true })).toBe(false);
  });

  test("a supervisor adds their subtree, the Project admin anyone but the observer", () => {
    expect(mayAddToGroup(org, "head", "w2")).toBe(true);
    expect(mayAddToGroup(org, "s1", "w1")).toBe(true);
    expect(mayAddToGroup(org, "s1", "s1")).toBe(true);
    expect(mayAddToGroup(org, "s1", "w2")).toBe(false);
    expect(mayAddToGroup(org, "s1", "gone")).toBe(false);
    expect(mayAddToGroup(org, "admin", "loner")).toBe(true);
    expect(mayAddToGroup(org, "admin", "observer")).toBe(false);
    expect(mayAddToGroup(org, "w1", "w1b")).toBe(false);
  });
});
