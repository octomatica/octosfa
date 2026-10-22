// Photo files in S3-compatible storage (RFC-1 «Фото»): MinIO locally and in CI, Backblaze B2 on
// staging. The worker reads originals and writes thumbnails next to them (ADR-0067 п. 2); exports
// stream originals into a ZIP and write their files under `exports/…` (ADR-0076 п. 5).
import type { Readable } from "node:stream";
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import type { PhotoStorageConfig } from "../config.ts";

/**
 * Size of a part of a multipart upload: S3 and B2 take parts of at least 5 MiB (but the last); a
 * part is held in memory while it is sent.
 */
export const PART_BYTES = 8 * 1024 * 1024;

export interface PhotoFiles {
  /** Bytes of the object; `undefined` if there is no such object. */
  get(key: string): Promise<Uint8Array | undefined>;
  /** Stores a JPEG under `key`. */
  put(key: string, body: Uint8Array): Promise<void>;
  /** The object as a stream; `undefined` if there is no such object. */
  stream(key: string): Promise<Readable | undefined>;
  /**
   * Stores what `body` yields under `key` as it comes: one PUT for a small file, a multipart
   * upload by parts of `partBytes` otherwise (aborted on failure). Returns the size in bytes.
   */
  upload(
    key: string,
    contentType: string,
    body: AsyncIterable<Uint8Array | string>,
    partBytes?: number,
  ): Promise<number>;
  /**
   * Deletes the objects (retention, ADR-0086); an absent key is not an error, so a repeat after a
   * crash deletes nothing new. Throws if storage refused any of them.
   */
  remove(keys: readonly string[]): Promise<void>;
  close(): void;
}

/** S3 DeleteObjects takes at most this many keys. */
const DELETE_BATCH = 1000;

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
    async stream(key) {
      try {
        const object = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
        return object.Body as Readable | undefined;
      } catch (err) {
        if (err instanceof NoSuchKey) return undefined;
        throw err;
      }
    },
    async upload(key, contentType, body, partBytes = PART_BYTES) {
      const Bucket = config.bucket;
      let chunks: Uint8Array[] = [];
      let held = 0;
      let total = 0;
      let uploadId: string | undefined;
      const parts: { ETag: string | undefined; PartNumber: number }[] = [];
      const take = () => {
        const part = Buffer.concat(chunks, held);
        chunks = [];
        held = 0;
        return part;
      };
      const sendPart = async () => {
        if (uploadId === undefined) {
          const created = await client.send(
            new CreateMultipartUploadCommand({ Bucket, Key: key, ContentType: contentType }),
          );
          uploadId = created.UploadId as string;
        }
        const PartNumber = parts.length + 1;
        const part = take();
        const sent = await client.send(
          new UploadPartCommand({
            Bucket,
            Key: key,
            UploadId: uploadId,
            PartNumber,
            Body: part,
            ContentLength: part.byteLength,
          }),
        );
        parts.push({ ETag: sent.ETag, PartNumber });
      };
      try {
        for await (const chunk of body) {
          const bytes = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
          chunks.push(bytes);
          held += bytes.byteLength;
          total += bytes.byteLength;
          if (held >= partBytes) await sendPart();
        }
        if (uploadId === undefined) {
          const whole = take();
          await client.send(
            new PutObjectCommand({
              Bucket,
              Key: key,
              Body: whole,
              ContentType: contentType,
              ContentLength: whole.byteLength,
            }),
          );
          return total;
        }
        if (held > 0) await sendPart();
        await client.send(
          new CompleteMultipartUploadCommand({
            Bucket,
            Key: key,
            UploadId: uploadId,
            MultipartUpload: { Parts: parts },
          }),
        );
        return total;
      } catch (err) {
        if (uploadId !== undefined) {
          await client
            .send(new AbortMultipartUploadCommand({ Bucket, Key: key, UploadId: uploadId }))
            .catch(() => {});
        }
        throw err;
      }
    },
    async remove(keys) {
      for (let i = 0; i < keys.length; i += DELETE_BATCH) {
        const chunk = keys.slice(i, i + DELETE_BATCH);
        const result = await client.send(
          new DeleteObjectsCommand({
            Bucket: config.bucket,
            Delete: { Objects: chunk.map((Key) => ({ Key })), Quiet: true },
          }),
        );
        const failed = (result.Errors ?? []).filter((e) => e.Code !== "NoSuchKey");
        if (failed.length > 0) {
          throw new Error(`storage refused to delete ${failed.length} objects: ${failed[0]?.Code}`);
        }
      }
    },
    close() {
      client.destroy();
    },
  };
}
