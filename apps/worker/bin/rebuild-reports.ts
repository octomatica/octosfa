// `node bin/rebuild-reports.ts --project <id> [--from <date>]`; logic in src/rebuild-cli.ts.
import { runRebuild } from "../src/rebuild-cli.ts";

process.exitCode = await runRebuild(process.argv.slice(2), process.env, (line) =>
  console.log(line),
);
