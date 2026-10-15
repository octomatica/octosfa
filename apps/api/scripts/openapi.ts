// Writes contracts/openapi/<surface>.yaml from the Zod schemas of the routes.
// CI regenerates and fails on any diff (RFC-3 gate 2), see scripts/ci/contracts-check.sh.
import { writeFile } from "node:fs/promises";
import { generateOpenApi, SURFACES, type Surface } from "../src/openapi.ts";

const dir = new URL("../../../contracts/openapi/", import.meta.url);
for (const surface of Object.keys(SURFACES) as Surface[]) {
  const file = new URL(`${surface}.yaml`, dir);
  await writeFile(file, await generateOpenApi(surface));
  console.log(`wrote ${file.pathname}`);
}
