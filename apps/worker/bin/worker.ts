// Process entry point: `node bin/worker.ts`. Logic lives in src/main.ts (tested in-process).
import { start } from "../src/main.ts";

const running = await start(process.env);
if (running) {
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      running.stop().then(
        () => process.exit(0),
        () => process.exit(1),
      );
    });
  }
} else {
  process.exitCode = 1;
}
