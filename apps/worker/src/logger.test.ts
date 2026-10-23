import { Writable } from "node:stream";
import { expect, test } from "vitest";
import { FILTERED } from "./errors.ts";
import { createLogger } from "./logger.ts";

/** Lines the logger wrote, parsed. */
function sink(): { stream: Writable; lines: Record<string, unknown>[]; text: () => string } {
  const raw: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, done) {
      raw.push(...chunk.toString("utf8").split("\n").filter(Boolean));
      done();
    },
  });
  return {
    stream,
    get lines() {
      return raw.map((line) => JSON.parse(line) as Record<string, unknown>);
    },
    text: () => raw.join("\n"),
  };
}

/** The shape of drizzle-orm's `DrizzleQueryError` with a pg `DatabaseError` cause (#291). */
function failedQuery(): Error {
  const cause = Object.assign(
    new Error('null value in column "name" violates not-null constraint'),
    {
      code: "23502",
      detail: "Failing row contains (7, anna@example.test, null).",
    },
  );
  const params = ["Outlet of Anna Field", "anna@example.test"];
  return Object.assign(
    new Error(
      `Failed query: insert into "rpt_visits" ("outlet", "staff") values ($1, $2)\nparams: ${params}`,
      { cause },
    ),
    { query: 'insert into "rpt_visits" ("outlet", "staff") values ($1, $2)', params },
  );
}

test("an error keeps SQL, code and cause but not the values of the row", () => {
  const out = sink();
  createLogger("info", out.stream).fatal({ err: failedQuery() }, "failed to start");

  const err = out.lines[0]?.err as Record<string, unknown>;
  expect(err.message).toBe(
    `Failed query: insert into "rpt_visits" ("outlet", "staff") values ($1, $2)\nparams: ${FILTERED}: null value in column "name" violates not-null constraint`,
  );
  expect(err.stack).toContain(`params: ${FILTERED}`);
  expect(err).not.toHaveProperty("params");
  expect(out.text()).not.toContain("Anna Field");
  expect(out.text()).not.toContain("anna@example.test");
});

test("a Postgres error loses its detail and keeps its code", () => {
  const out = sink();
  createLogger("info", out.stream).error({ err: failedQuery().cause }, "probe");
  expect(out.lines[0]?.err).toMatchObject({ code: "23502" });
  expect(out.lines[0]?.err).not.toHaveProperty("detail");
  expect(out.lines[0]).toMatchObject({ service: "worker" });
});
