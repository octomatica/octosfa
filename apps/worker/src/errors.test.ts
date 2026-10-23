import * as Sentry from "@sentry/node";
import { expect, test } from "vitest";
import {
  createErrorReporter,
  FILTERED,
  HEARTBEAT_MONITOR,
  scrubEvent,
  scrubText,
} from "./errors.ts";

/** Events (and check-ins) of the envelopes the SDK would have sent (as in apps/api). */
function testTransport(
  events: Sentry.Event[],
  checkIns: Record<string, unknown>[] = [],
): Sentry.NodeOptions["transport"] {
  return (options) =>
    Sentry.createTransport(options, async (request) => {
      const body =
        typeof request.body === "string" ? request.body : new TextDecoder().decode(request.body);
      const lines = body.split("\n").filter(Boolean);
      for (let i = 1; i + 1 < lines.length; i += 2) {
        const header = JSON.parse(lines[i] as string) as { type: string };
        if (header.type === "event") events.push(JSON.parse(lines[i + 1] as string));
        if (header.type === "check_in") checkIns.push(JSON.parse(lines[i + 1] as string));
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
  // The transport may deliver the two envelopes in either order.
  const job = events.find((e) => e.tags?.job === "marts.visit_accepted");
  expect(job).toMatchObject({
    environment: "staging",
    release: "abc123",
    server_name: "worker",
    tags: { service: "worker", job: "marts.visit_accepted", tenant: "t1", project: "p1" },
  });
  expect(job?.user).toBeUndefined();
  expect(job?.breadcrumbs ?? []).toEqual([]);
  expect(events.find((e) => e.tags?.job === "marts.round")?.tags).toEqual({
    service: "worker",
    job: "marts.round",
  });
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

test("ADR-0090: a threshold is a warning with its tags and fingerprint, one issue per project", async () => {
  const events: Sentry.Event[] = [];
  const reporter = createErrorReporter({
    dsn: "https://public@sentry.example/1",
    environment: "staging",
    release: "abc123",
    processHandlers: false,
    transport: testTransport(events),
  });
  reporter.captureThreshold({
    threshold: "outbox_lag",
    tenant: "t1",
    project: "p1",
    value: 12,
    limit: 5,
  });
  await reporter.close();
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({
    level: "warning",
    message: "threshold outbox_lag: 12 > 5",
    environment: "staging",
    fingerprint: ["threshold", "outbox_lag", "p1"],
    extra: { value: 12, limit: 5 },
    tags: {
      service: "worker",
      job: "alerts",
      alert: "threshold",
      threshold: "outbox_lag",
      tenant: "t1",
      project: "p1",
    },
  });
  expect(events[0]?.user).toBeUndefined();
});

test("ADR-0090: the heartbeat checks in to the worker's monitor with its schedule", async () => {
  const checkIns: Record<string, unknown>[] = [];
  const reporter = createErrorReporter({
    dsn: "https://public@sentry.example/1",
    environment: "staging",
    release: "abc123",
    processHandlers: false,
    transport: testTransport([], checkIns),
  });
  reporter.checkIn("ok");
  reporter.checkIn("error");
  await reporter.close();
  expect(checkIns).toHaveLength(2);
  expect(checkIns[0]).toMatchObject({
    monitor_slug: HEARTBEAT_MONITOR,
    status: "ok",
    environment: "staging",
    release: "abc123",
    monitor_config: {
      schedule: { type: "interval", value: 5, unit: "minute" },
      checkin_margin: 3,
      max_runtime: 5,
      failure_issue_threshold: 1,
      recovery_threshold: 1,
    },
  });
  expect(checkIns[1]).toMatchObject({ monitor_slug: HEARTBEAT_MONITOR, status: "error" });
});
