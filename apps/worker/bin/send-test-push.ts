// `node bin/send-test-push.ts --user <email> [--project <id>]`; logic in src/push/test-push.ts.
import { runSendTestPush } from "../src/push/test-push.ts";

process.exitCode = await runSendTestPush(process.argv.slice(2), process.env, (line) =>
  console.log(line),
);
