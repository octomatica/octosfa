import { beforeAll, describe, expect, test } from "vitest";
import {
  addVisit,
  createWorld,
  mart,
  migratedDatabase,
  type TestDatabase,
  type World,
} from "../test/db.ts";
import { parseArgs, runRebuild, USAGE } from "./rebuild-cli.ts";

describe("parseArgs", () => {
  test("one project or all, an optional date", () => {
    const id = "0a000000-0000-4000-8000-000000000002";
    expect(parseArgs(["--project", id])).toEqual({ project: id, from: undefined });
    expect(parseArgs(["--all", "--from", "2026-10-01"])).toEqual({
      project: undefined,
      from: "2026-10-01",
    });
    expect(parseArgs([])).toBe(USAGE);
    expect(parseArgs(["--all", "--project", id])).toBe(USAGE);
    expect(parseArgs(["--project", "x"])).toMatch(/^--project must be a uuid/);
    expect(parseArgs(["--all", "--from", "1.10"])).toMatch(/^--from must be a date/);
    expect(parseArgs(["--force"])).toMatch(/^unknown argument --force/);
  });
});

describe("runRebuild", () => {
  let db: TestDatabase;
  let w: World;
  beforeAll(async () => {
    db = await migratedDatabase();
    w = await createWorld(db.ownerUrl, "Cli");
    await addVisit(db.ownerUrl, w, { date: "2026-10-10" });
  });

  test("rebuilds the project and says so with ids and counts only", async () => {
    const out: string[] = [];
    expect(
      await runRebuild(["--project", w.project], { DATABASE_URL_APP: db.appUrl }, (l) =>
        out.push(l),
      ),
    ).toBe(0);
    expect(out).toEqual([`project ${w.project}: marts rebuilt, 1 days of visits and plans`]);
    expect(await mart(db.ownerUrl, "fact_visit", w, "visit_id")).toHaveLength(1);
    out.length = 0;
    expect(await runRebuild(["--all"], { DATABASE_URL_APP: db.appUrl }, (l) => out.push(l))).toBe(
      0,
    );
    expect(out).toEqual([`project ${w.project}: marts rebuilt, 1 days of visits and plans`]);
  });

  test("bad arguments, no database URL, unknown project, a failure", async () => {
    const out: string[] = [];
    const push = (l: string) => out.push(l);
    expect(await runRebuild([], { DATABASE_URL_APP: db.appUrl }, push)).toBe(2);
    expect(await runRebuild(["--all"], {}, push)).toBe(2);
    expect(
      await runRebuild(
        ["--project", "00000000-0000-4000-8000-000000000000"],
        { DATABASE_URL_APP: db.appUrl },
        push,
      ),
    ).toBe(1);
    const wrong = new URL(db.appUrl);
    wrong.password = "wrong";
    expect(await runRebuild(["--all"], { DATABASE_URL_APP: wrong.toString() }, push)).toBe(1);
    expect(out.slice(1)).toEqual([
      "DATABASE_URL_APP is not set",
      "project 00000000-0000-4000-8000-000000000000 not found",
      expect.stringMatching(/^rebuild failed: /),
    ]);
    expect(out.join("\n")).not.toContain("wrong");
  });
});
