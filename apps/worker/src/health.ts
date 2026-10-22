// `GET /health` of the worker for the Docker health-check (infra/staging/compose.yaml): 200 when
// Postgres answers and the loop gave a sign of life recently, 503 otherwise. Only on 127.0.0.1.
import { createServer, type Server } from "node:http";
import type { AppDatabase } from "@sfa/db";

export interface HealthDeps {
  db: Pick<AppDatabase, "ping">;
  /** Time of the worker's last sign of life (ms since epoch). */
  lastBeat: () => number;
  /** A loop silent for longer is stuck. */
  staleAfterMs: number;
}

export async function startHealthServer(deps: HealthDeps, port: number): Promise<Server> {
  const server = createServer((request, response) => {
    if (request.method !== "GET" || request.url !== "/health") {
      response.writeHead(404).end();
      return;
    }
    const send = (ok: boolean, database: boolean, loop: boolean) =>
      response.writeHead(ok ? 200 : 503, { "content-type": "application/json" }).end(
        JSON.stringify({
          status: ok ? "ok" : "unavailable",
          checks: { database: database ? "ok" : "unavailable", loop: loop ? "ok" : "stale" },
        }),
      );
    const loop = Date.now() - deps.lastBeat() <= deps.staleAfterMs;
    deps.db.ping().then(
      () => send(loop, true, loop),
      () => send(false, false, loop),
    );
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve());
  });
  return server;
}
