import * as Sentry from "@sentry/node";
import { expect, test } from "vitest";
import { createErrorReporter, FILTERED, scrubEvent, scrubText } from "./errors.ts";

/** Events of the envelopes the SDK would have sent (as in apps/api). */
function testTransport(events: Sentry.Event[]): Sentry.NodeOptions["transport"] {
  return (options) =>
    Sentry.createTransport(options, async (request) => {
      const body =
        typeof request.body === "string" ? request.body : new TextDecoder().decode(request.body);
      const lines = body.split("\n").filter(Boolean);
      for (let i = 1; i + 1 < lines.length; i += 2) {
        const header = JSON.parse(lines[i] as string) as { type: string };
        if (header.type === "event") events.push(JSON.parse(lines[i + 1] as string));
      }
      return { statusCode: 200 };
    });
}

test("a job error goes to Sentry with its tags, environment and release, without a user", async () => {
  const events: Sentry.Event[] = [];
  const reporter = createErrorReporter({
    dsn: "https://public@sentry.example/1",
    environment: "staging",
    release: "abc123",
    processHandlers: false,
    transport: testTransport(events),
  });
  reporter.captureJobError(new Error("boom"), {
    job: "marts.visit_accepted",
    tenant: "t1",
    project: "p1",
  });
  reporter.captureJobError(new Error("round"), { job: "marts.round" });
  await reporter.close();
  expect(events).toHaveLength(2);
  expect(events[0]).toMatchObject({
    environment: "staging",
    release: "abc123",
    server_name: "worker",
    tags: { service: "worker", job: "marts.visit_accepted", tenant: "t1", project: "p1" },
  });
  expect(events[0]?.user).toBeUndefined();
  expect(events[0]?.breadcrumbs ?? []).toEqual([]);
  expect(events[1]?.tags).toEqual({ service: "worker", job: "marts.round" });
});

test("#38: query parameters, emails and tokens leave the text of a job error and of its cause", async () => {
  const events: Sentry.Event[] = [];
  const reporter = createErrorReporter({
    dsn: "https://public@sentry.example/1",
    environment: "staging",
    release: "abc123",
    processHandlers: false,
    transport: testTransport(events),
  });
  // Built, not written: the SDK sends the source lines around a frame of this file.
  const person = ["Anna", "Field"].join(" ");
  const err = new Error(
    `Failed query: insert into "fact_visit" ("staff_name") values ($1)\nparams: ${person}`,
  );
  err.cause = new Error(`no access for ${["anna", "example.test"].join("@")}`);
  reporter.captureJobError(err, { job: "marts.visit_accepted" });
  await reporter.close();
  expect(events).toHaveLength(1);
  const values = events[0]?.exception?.values?.map((v) => v.value);
  expect(values).toContain(
    `Failed query: insert into "fact_visit" ("staff_name") values ($1)\nparams: ${FILTERED}`,
  );
  expect(values).toContain(`no access for ${FILTERED}`);
  expect(JSON.stringify(events[0])).not.toContain(person);
});

test("scrubText and scrubEvent: emails, JWT and Bearer credentials; no user or request", () => {
  expect(scrubText("Bearer abc.def for a@b.test, eyJa.eyJb.c")).toBe(
    `${FILTERED} for ${FILTERED}, ${FILTERED}`,
  );
  expect(scrubEvent({ message: "a@b.test", user: { id: "u1" }, request: { url: "/x" } })).toEqual({
    message: FILTERED,
  });
  expect(scrubEvent({ exception: { values: [{ type: "Error" }] } })).toEqual({
    exception: { values: [{ type: "Error" }] },
  });
});
