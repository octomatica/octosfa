// Process entry point: `node bin/server.ts`. Logic lives in src/main.ts (tested in-process);
// src/main.test.ts runs this file as a child process for the exit code.
import { start } from "../src/main.ts";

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
