// Files of a project in the photo bucket (task 7.5, ADR-0091 п. 4): visit and task photos with
// their thumbnails and chat attachments (ADR-0100 п. 10) under `{project}/`, exports under
// `exports/{project}/` (RFC-1, ADR-0054, ADR-0067, ADR-0076). Listed and deleted by prefix, so a file the database no longer knows about
// (a thumbnail written meanwhile, a failed upload) goes as well.
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  NoSuchKey,
  S3Client,
} from "@aws-sdk/client-s3";
import type { PhotoStorageConfig } from "../config.ts";

/** S3 DeleteObjects takes at most this many keys; ListObjectsV2 returns as many per page. */
const PAGE = 1000;

export const projectPrefixes = (projectId: string): string[] => [
  `${projectId}/`,
  `exports/${projectId}/`,
];

export interface PrefixUsage {
  prefix: string;
  objects: number;
  bytes: number;
}

export interface ProjectFiles {
  /** Objects and bytes under each prefix of the project; changes nothing. */
  usage(projectId: string): Promise<PrefixUsage[]>;
  /**
   * Deletes every object under the prefixes of the project; returns how many. On B2 a deletion
   * hides the file and the bucket rule «Keep only the last version» removes it a day later
   * (infra/CLAUDE.md). Throws if storage refused any key.
   */
  remove(projectId: string): Promise<number>;
  /** Contents of one object (a chat attachment for `export-chat-data`); undefined if it is gone. */
  get(key: string): Promise<Uint8Array | undefined>;
  close(): void;
}

export function createProjectFiles(config: PhotoStorageConfig): ProjectFiles {
  const client = new S3Client({
    ...(config.endpoint === undefined ? {} : { endpoint: config.endpoint }),
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });

  async function* pages(prefix: string) {
    let token: string | undefined;
    do {
      const page = await client.send(
        new ListObjectsV2Command({
          Bucket: config.bucket,
          Prefix: prefix,
          MaxKeys: PAGE,
          ...(token === undefined ? {} : { ContinuationToken: token }),
        }),
      );
      yield page.Contents ?? [];
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token !== undefined);
  }

  return {
    async usage(projectId) {
      const out: PrefixUsage[] = [];
      for (const prefix of projectPrefixes(projectId)) {
        const usage = { prefix, objects: 0, bytes: 0 };
        for await (const objects of pages(prefix)) {
          usage.objects += objects.length;
          for (const o of objects) usage.bytes += o.Size ?? 0;
        }
        out.push(usage);
      }
      return out;
    },
    async remove(projectId) {
      let removed = 0;
      for (const prefix of projectPrefixes(projectId)) {
        // Deleting while listing would shift the pages: delete page by page from the start again.
        let previous: string | undefined;
        for (;;) {
          const first = await pages(prefix).next();
          const keys = (first.value ?? []).flatMap((o) => (o.Key ? [o.Key] : []));
          if (keys.length === 0) break;
          if (keys[0] === previous) throw new Error("storage still lists objects it deleted");
          previous = keys[0];
          const result = await client.send(
            new DeleteObjectsCommand({
              Bucket: config.bucket,
              Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
            }),
          );
          if (result.Errors && result.Errors.length > 0) {
            throw new Error(
              `storage refused to delete ${result.Errors.length} object(s): ${result.Errors[0]?.Code ?? "unknown"}`,
            );
          }
          removed += keys.length;
        }
      }
      return removed;
    },
    async get(key) {
      try {
        const object = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
        return await object.Body?.transformToByteArray();
      } catch (err) {
        if (err instanceof NoSuchKey) return undefined;
        throw err;
      }
    },
    close: () => client.destroy(),
  };
}
