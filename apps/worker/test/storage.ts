// MinIO and Valkey in containers for thumbnail tests (ADR-0067): the images of infra/compose.yaml,
// test-only credentials. Like apps/api/test/minio.ts (apps do not import each other).
import { CreateBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { startContainer } from "@sfa/db/testing";
import { GenericContainer, type StartedTestContainer, Wait } from "testcontainers";
import type { PhotoStorageConfig } from "../src/config.ts";

/** Same image as infra/compose.yaml (official MinIO images are not pullable, infra/CLAUDE.md). */
const MINIO_IMAGE = "bitnamilegacy/minio:2025.7.23-debian-12-r3";
const VALKEY_IMAGE = "valkey/valkey:8.1.10-alpine";
const USER = "sfa_test_minio";
const PASSWORD = "sfa_test_minio_password";

export interface Minio {
  config: PhotoStorageConfig;
  /** A client of the bucket with the same credentials, for checks and setup. */
  client: S3Client;
  stop(): Promise<void>;
}

export async function startMinio(bucket = "sfa-photos"): Promise<Minio> {
  const container: StartedTestContainer = await startContainer(() =>
    new GenericContainer(MINIO_IMAGE)
      .withEnvironment({ MINIO_ROOT_USER: USER, MINIO_ROOT_PASSWORD: PASSWORD })
      .withExposedPorts(9000)
      // Bitnami restarts MinIO after its setup: wait for the final start, then retry the bucket.
      .withWaitStrategy(
        Wait.forAll([
          Wait.forLogMessage(/\*\* Starting MinIO \*\*/),
          Wait.forHttp("/minio/health/ready", 9000).forStatusCode(200),
        ]),
      )
      .start(),
  );
  const endpoint = `http://${container.getHost()}:${container.getMappedPort(9000)}`;
  const config: PhotoStorageConfig = {
    endpoint,
    region: "us-east-1",
    bucket,
    forcePathStyle: true,
    accessKeyId: USER,
    secretAccessKey: PASSWORD,
  };
  const client = new S3Client({
    endpoint,
    region: config.region,
    forcePathStyle: true,
    credentials: { accessKeyId: USER, secretAccessKey: PASSWORD },
  });
  for (let attempt = 1; ; attempt++) {
    try {
      await client.send(new CreateBucketCommand({ Bucket: bucket }));
      break;
    } catch (err) {
      if (attempt >= 30) throw err;
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }
  return {
    config,
    client,
    async stop() {
      client.destroy();
      await container.stop();
    },
  };
}

export interface Valkey {
  url: string;
  stop(): Promise<void>;
}

export async function startValkey(): Promise<Valkey> {
  const container = await startContainer(() =>
    new GenericContainer(VALKEY_IMAGE)
      .withExposedPorts(6379)
      .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/))
      .start(),
  );
  return {
    url: `redis://${container.getHost()}:${container.getMappedPort(6379)}`,
    stop: async () => {
      await container.stop();
    },
  };
}
