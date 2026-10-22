import type { Server } from "node:http";
import { afterEach, expect, test } from "vitest";
import { startHealthServer } from "./health.ts";

let server: Server | undefined;
afterEach(() => new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined))));

async function health(ping: () => Promise<void>, lastBeat: number) {
  server = await startHealthServer(
    { db: { ping }, lastBeat: () => lastBeat, staleAfterMs: 1_000 },
    0,
  );
  const { port } = server.address() as { port: number };
  const response = await fetch(`http://127.0.0.1:${port}/health`);
  return { status: response.status, body: await response.json() };
}

test("503 when the loop has been silent longer than allowed", async () => {
  expect(await health(async () => undefined, Date.now() - 5_000)).toEqual({
    status: 503,
    body: { status: "unavailable", checks: { database: "ok", loop: "stale" } },
  });
});

test("503 when Postgres does not answer", async () => {
  expect(await health(() => Promise.reject(new Error("down")), Date.now())).toEqual({
    status: 503,
    body: { status: "unavailable", checks: { database: "unavailable", loop: "ok" } },
  });
});

test("a taken port fails the start", async () => {
  server = await startHealthServer(
    { db: { ping: async () => undefined }, lastBeat: Date.now, staleAfterMs: 1_000 },
    0,
  );
  const { port } = server.address() as { port: number };
  await expect(
    startHealthServer(
      { db: { ping: async () => undefined }, lastBeat: Date.now, staleAfterMs: 1 },
      port,
    ),
  ).rejects.toThrow(/EADDRINUSE/);
});
