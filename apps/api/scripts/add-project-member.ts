// Adds a user to an existing project (ADR-0004, S0-T1):
//   NEW_PASSWORD=… pnpm --filter @sfa/api auth:add-project-member \
//     --email anna@example.com --name "Anna Field" --role field_worker \
//     --tenant Demo --project "Demo Merch"          # or --project <project id>
// or the password on stdin. Env: DATABASE_URL_PLATFORM, DATABASE_URL_APP. The password is never an
// argument (it would show in `ps`) and is needed only when the user does not exist yet.
import { text } from "node:stream/consumers";
import { runAddProjectMember } from "../src/modules/auth/index.ts";
import { projectMembers } from "../src/modules/projects/index.ts";

process.exitCode = await runAddProjectMember(
  process.argv.slice(2),
  {
    env: process.env,
    print: (line) => console.log(line),
    readStdin: () => (process.stdin.isTTY ? Promise.resolve("") : text(process.stdin)),
  },
  projectMembers,
);
