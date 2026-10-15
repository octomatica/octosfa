// Process entry point: `node src/server.ts`. Logic lives in main.ts (tested in-process).
import { start } from "./main.ts";

const running = await start(process.env);
if (running) {
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      running.app.log.info({ signal }, "shutting down");
      running.stop().then(
        () => process.exit(0),
        () => process.exit(1),
      );
    });
  }
} else {
  process.exitCode = 1;
}
