// The worker process: configuration errors, health, the first filling and a NOTIFY-driven round
// (S5-2: a committed event reaches the marts without waiting for the poll).
import { Writable } from "node:stream";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  addVisit,
  createWorld,
  enqueue,
  mart,
  migratedDatabase,
  type TestDatabase,
  type World,
} from "../test/db.ts";
import { start } from "./main.ts";

let db: TestDatabase;
let w: World;

beforeAll(async () => {
  db = await migratedDatabase();
  w = await createWorld(db.ownerUrl, "Process");
});

function sink() {
  const lines: Record<string, unknown>[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      for (const line of String(chunk).split("\n").filter(Boolean)) lines.push(JSON.parse(line));
      callback();
    },
  });
  return { lines, stream };
}

async function until(check: () => Promise<boolean>, timeoutMs = 10_000) {
  const end = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

describe("start", () => {
  test("a bad environment is a fatal line with the names, without the values", async () => {
    const { lines, stream } = sink();
    const running = await start(
      { DATABASE_URL_APP: "mysql://secret-value@x/db", POLL_SECONDS: "0", LOG_LEVEL: "loud" },
      stream,
    );
    expect(running).toBeUndefined();
    expect(lines[0]).toMatchObject({ level: 60, msg: "invalid configuration" });
    expect(JSON.stringify(lines)).not.toContain("secret-value");
    expect(lines[0]?.problems).toEqual([
      "DATABASE_URL_APP must be a postgres:// URL",
      "POLL_SECONDS must be an integer from 1 to 3600",
      "LOG_LEVEL must be one of fatal, error, warn, info, debug, trace, silent",
    ]);
  });

  test("a recognition provider without Valkey and the photo storage is off, with a warning", async () => {
    const { lines, stream } = sink();
    const running = await start(
      {
        DATABASE_URL_APP: db.appUrl,
        HEALTH_PORT: "0",
        POLL_SECONDS: "3600",
        RECOGNITION_PROVIDER: "fake",
      },
      stream,
    );
    try {
      expect(running).toBeDefined();
      expect(lines.map((l) => l.msg)).toContain(
        "REDIS_URL or the photo storage is not set: shelf recognition is off",
      );
    } finally {
      await running?.stop();
    }
  });

  describe("running", () => {
    let running: Awaited<ReturnType<typeof start>>;
    const { lines, stream } = sink();
    let port = 0;

    afterAll(async () => {
      await running?.stop();
    });

    test("fills the marts of a project that has data, answers /health, applies a notified event", async () => {
      const early = await addVisit(db.ownerUrl, w, { date: "2026-10-10" });
      running = await start(
        { DATABASE_URL_APP: db.appUrl, HEALTH_PORT: "0", POLL_SECONDS: "3600", LOG_LEVEL: "debug" },
        stream,
      );
      expect(running).toBeDefined();
      port = (running?.health.address() as { port: number } | undefined)?.port ?? 0;
      const health = await fetch(`http://127.0.0.1:${port}/health`);
      expect(health.status).toBe(200);
      expect(await health.json()).toEqual({
        status: "ok",
        checks: { database: "ok", loop: "ok" },
      });
      expect((await fetch(`http://127.0.0.1:${port}/other`)).status).toBe(404);

      // First filling: the visit had no event, the marts were empty.
      // The line comes after the dimensions, which are written after the facts.
      await until(async () => lines.some((l) => l.msg === "marts: first filling done"));
      expect((await mart(db.ownerUrl, "fact_visit", w, "visit_id")).map((f) => f.visit_id)).toEqual(
        [early.id],
      );

      // The poll is an hour away: only NOTIFY can bring this one in.
      await running?.worker.idle();
      const visit = await addVisit(db.ownerUrl, w, { date: "2026-10-11" });
      await enqueue(db.ownerUrl, w, "visit_accepted", {
        visit_id: visit.id,
        local_date: "2026-10-11",
      });
      await until(async () => (await mart(db.ownerUrl, "fact_visit", w, "visit_id")).length === 2);
      // Lines carry ids and counts, never connection strings.
      expect(JSON.stringify(lines)).not.toContain("test-only-role-password");
    });

    test("a failing event is logged with its code and kept for a retry", async () => {
      const visit = await addVisit(db.ownerUrl, w, {
        date: "2026-10-12",
        answers: [{ key: "facings", value: "many" }],
      });
      await enqueue(db.ownerUrl, w, "visit_accepted", {
        visit_id: visit.id,
        local_date: "2026-10-12",
      });
      await until(async () => lines.some((l) => l.msg === "marts: events failed, retry later"));
      expect(lines.find((l) => l.msg === "marts: events failed, retry later")).toMatchObject({
        kind: "visit_accepted",
        code: "22P02",
        project: w.project,
      });
    });
  });
});
