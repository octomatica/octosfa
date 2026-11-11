// `node bin/reseal-connector-secrets.ts`; logic in src/orders/reseal.ts (ADR-0134 п. 2).
import { runReseal } from "../src/orders/reseal.ts";

process.exitCode = await runReseal(process.env, (line) => console.log(line));
