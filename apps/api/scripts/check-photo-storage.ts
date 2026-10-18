// Photo storage is reachable (task 1.13): HEAD of the bucket with the keys of the API. Run by the
// staging deploy (`storage-check` of infra/staging/compose.yaml) from the server, before anything
// is changed. A key limited to one bucket (ADR-0006) is enough: no ListBuckets on the account.
// Env: S3_BUCKET_PHOTOS, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_ENDPOINT, S3_REGION,
// S3_FORCE_PATH_STYLE (as the API reads them, src/config.ts).
// Prints the bucket name and the outcome only: never the keys, the endpoint or a signed URL.
import { HeadBucketCommand, S3Client, S3ServiceException } from "@aws-sdk/client-s3";

const TIMEOUT_MS = 20_000;

const env = (name: string): string | undefined => process.env[name] || undefined;

const required = ["S3_BUCKET_PHOTOS", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const;
const missing = required.filter((name) => env(name) === undefined);
if (missing.length > 0) {
  console.error(`photo storage: ${missing.join(", ")} not set`);
  process.exit(1);
}
const bucket = env("S3_BUCKET_PHOTOS") as string;
const endpoint = env("S3_ENDPOINT");

const client = new S3Client({
  ...(endpoint === undefined ? {} : { endpoint }),
  region: env("S3_REGION") ?? "us-east-1",
  forcePathStyle: env("S3_FORCE_PATH_STYLE") === "true",
  credentials: {
    accessKeyId: env("S3_ACCESS_KEY_ID") as string,
    secretAccessKey: env("S3_SECRET_ACCESS_KEY") as string,
  },
  maxAttempts: 2,
});

/** What went wrong, in words an operator can act on; no values of the environment. */
function reason(err: unknown): string {
  if (err instanceof S3ServiceException && err.$metadata.httpStatusCode !== undefined) {
    const status = err.$metadata.httpStatusCode;
    if (status === 401 || status === 403) {
      return `no access (HTTP ${status}): wrong key, or the key is not allowed on this bucket`;
    }
    if (status === 404) return "no such bucket (HTTP 404)";
    if (status === 301 || status === 400) {
      return `refused (HTTP ${status}): the endpoint or region does not match the bucket`;
    }
    return `storage answered HTTP ${status}`;
  }
  if (err instanceof Error && err.name === "AbortError") {
    return `no network: no answer within ${TIMEOUT_MS / 1000} s`;
  }
  // Network errors of Node carry a code (ENOTFOUND, ECONNREFUSED…); their message names the host.
  const code = (err as { code?: unknown } | null)?.code;
  return `no network${typeof code === "string" ? ` (${code})` : ""}: the endpoint is not reachable`;
}

try {
  await client.send(new HeadBucketCommand({ Bucket: bucket }), {
    abortSignal: AbortSignal.timeout(TIMEOUT_MS),
  });
  console.log(`photo storage: bucket ${bucket} is reachable`);
} catch (err) {
  console.error(`photo storage: bucket ${bucket} is not reachable: ${reason(err)}`);
  process.exitCode = 1;
} finally {
  client.destroy();
}
