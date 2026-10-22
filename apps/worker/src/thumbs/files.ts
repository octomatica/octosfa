// Photo files in S3-compatible storage (RFC-1 «Фото»): MinIO locally and in CI, Backblaze B2 on
// staging. The worker reads originals and writes thumbnails next to them (ADR-0067 п. 2).
import { GetObjectCommand, NoSuchKey, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { PhotoStorageConfig } from "../config.ts";

export interface PhotoFiles {
  /** Bytes of the object; `undefined` if there is no such object. */
  get(key: string): Promise<Uint8Array | undefined>;
  /** Stores a JPEG under `key`. */
  put(key: string, body: Uint8Array): Promise<void>;
  close(): void;
}

export function createPhotoFiles(config: PhotoStorageConfig): PhotoFiles {
  const client = new S3Client({
    ...(config.endpoint === undefined ? {} : { endpoint: config.endpoint }),
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    // As in the API: neither B2 nor MinIO needs the default checksums of the SDK.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  return {
    async get(key) {
      try {
        const object = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
        return object.Body ? await object.Body.transformToByteArray() : new Uint8Array();
      } catch (err) {
        if (err instanceof NoSuchKey) return undefined;
        throw err;
      }
    },
    async put(key, body) {
      await client.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: key,
          Body: body,
          ContentType: "image/jpeg",
          ContentLength: body.byteLength,
        }),
      );
    },
    close() {
      client.destroy();
    },
  };
}
