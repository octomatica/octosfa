// `rebuild-reports --project <id> [--from <YYYY-MM-DD>]` and `rebuild-reports --all` (RFC-5
// «Перестройка», ADR-0064 п. 4), as sfa_app with the context of each project (Г3). With `--thumbs`
// it rebuilds no marts but queues thumbnails of the photos that have none (ADR-0066 п. 4). Prints
// ids and counts only. bin/rebuild-reports.ts runs it.
import { createAppDatabase } from "@sfa/db";
import { projectContexts, rebuildProject } from "./marts/rebuild.ts";
import { photosWithoutThumbnail } from "./thumbs/job.ts";
import { createThumbQueue, type ThumbQueue } from "./thumbs/queue.ts";

export const USAGE =
  "usage: rebuild-reports [--thumbs] --project <id> [--from <YYYY-MM-DD>] | [--thumbs] --all [--from <YYYY-MM-DD>]";

export interface RebuildArgs {
  project: string | undefined;
  from: string | undefined;
  /** Queue missing thumbnails instead of rebuilding the marts. */
  thumbs: boolean;
}

/** Jobs added to Valkey at once. */
const THUMB_CHUNK = 1000;

/** Parsed arguments, or an error message. */
export function parseArgs(argv: readonly string[]): RebuildArgs | string {
  let project: string | undefined;
  let from: string | undefined;
  let all = false;
  let thumbs = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--all") all = true;
    else if (arg === "--thumbs") thumbs = true;
    else if (arg === "--project") project = argv[++i];
    else if (arg === "--from") from = argv[++i];
    else return `unknown argument ${arg}\n${USAGE}`;
  }
  if (all === (project !== undefined)) return USAGE;
  if (project !== undefined && !/^[0-9a-f-]{36}$/i.test(project))
    return `--project must be a uuid\n${USAGE}`;
  if (from !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(from))
    return `--from must be a date YYYY-MM-DD\n${USAGE}`;
  return { project, from, thumbs };
}

/** Exit code: 0 — rebuilt, 1 — failed, 2 — bad arguments or environment. */
export async function runRebuild(
  argv: readonly string[],
  env: Record<string, string | undefined>,
  out: (line: string) => void,
  /** Tests: a queue instead of the one at REDIS_URL. */
  thumbQueue?: (redisUrl: string) => ThumbQueue,
): Promise<number> {
  const args = parseArgs(argv);
  if (typeof args === "string") {
    out(args);
    return 2;
  }
  if (!env.DATABASE_URL_APP) {
    out("DATABASE_URL_APP is not set");
    return 2;
  }
  if (args.thumbs && !env.REDIS_URL) {
    out("REDIS_URL is not set: --thumbs queues jobs in Valkey");
    return 2;
  }
  const db = createAppDatabase(env.DATABASE_URL_APP);
  const queue = args.thumbs ? (thumbQueue ?? createThumbQueue)(env.REDIS_URL as string) : undefined;
  try {
    const projects = await projectContexts(db, args.project);
    if (projects.length === 0) {
      out(args.project ? `project ${args.project} not found` : "no projects");
      return args.project ? 1 : 0;
    }
    for (const project of projects) {
      if (queue) {
        const photos = await photosWithoutThumbnail(db, project, args.from);
        for (let i = 0; i < photos.length; i += THUMB_CHUNK) {
          await queue.add(project, photos.slice(i, i + THUMB_CHUNK));
        }
        out(`project ${project.projectId}: ${photos.length} thumbnails queued`);
        continue;
      }
      const { days } = await rebuildProject(db, project, { from: args.from });
      out(`project ${project.projectId}: marts rebuilt, ${days} days of visits and plans`);
    }
    return 0;
  } catch (err) {
    out(`rebuild failed: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  } finally {
    await queue?.close();
    await db.close();
  }
}
