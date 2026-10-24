// Photo files in S3-compatible object storage (RFC-1 «Фото»): MinIO locally and in CI, Backblaze B2
// on staging (task 1.13). Files never pass through the API: the device uploads them by a presigned
// PUT, the API only signs links and checks the stored object.
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { PhotoStorageConfig } from "../../config.ts";

/** RFC-1: an upload link lives 15 minutes; the device asks for a new one when it expires. */
export const UPLOAD_URL_TTL_SECONDS = 15 * 60;

/** Photos are JPEG (RFC-1 «Фото»); the type is signed, so the device must send this header. */
export const PHOTO_CONTENT_TYPE = "image/jpeg";

/**
 * A photo link of the admin app (task 1.11) lives as long as an upload link: the card asks for new
 * links when it is reopened or refreshed.
 */
export const DOWNLOAD_URL_TTL_SECONDS = 15 * 60;

export interface DownloadUrl {
  url: string;
  expiresAt: Date;
}

export interface UploadUrl {
  url: string;
  /** Headers the PUT must carry exactly: they are part of the signature. */
  headers: Record<string, string>;
  expiresAt: Date;
}

export interface PhotoStorage {
  /**
   * Presigned PUT of `key`, valid for UPLOAD_URL_TTL_SECONDS from `now`. With `sizeBytes` the
   * length is signed too (ADR-0020): storage accepts only a file of exactly this size. The type is
   * JPEG unless `contentType` says otherwise (a file of a chat, ADR-0104 п. 4).
   */
  uploadUrl(key: string, now: Date, sizeBytes?: number, contentType?: string): Promise<UploadUrl>;
  /**
   * Stores a JPEG file under `key` from the API itself: only the example photo of a task set in
   * the admin app (ADR-0054 п. 5) and an attachment of a chat sent from it (ADR-0104 п. 3), whose
   * browser cannot write to the bucket. The type is JPEG unless `contentType` says otherwise.
   */
  putObject(key: string, body: Uint8Array, contentType?: string): Promise<void>;
  /** Size in bytes of the stored object (HEAD); `undefined` if there is no such object. */
  objectSize(key: string): Promise<number | undefined>;
  /**
   * Deletes the object (ADR-0020 п. 3). Without versioning (MinIO) it is gone; a versioned bucket
   * (B2) only hides it, the rule «Keep only the last version» of the bucket removes the versions.
   */
  deleteObject(key: string): Promise<void>;
  /**
   * Presigned GET of `key`, valid for DOWNLOAD_URL_TTL_SECONDS from `now`, or `ttlSeconds` (an
   * export file, ADR-0076 п. 4); with `fileName` the browser saves it under that name.
   */
  downloadUrl(key: string, now: Date, options?: DownloadOptions): Promise<DownloadUrl>;
}

export interface DownloadOptions {
  ttlSeconds?: number | undefined;
  fileName?: string | undefined;
}

/** `Content-Disposition` of a download: an ASCII fallback and the UTF-8 name (RFC 6266). */
export function attachmentDisposition(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

export function createS3PhotoStorage(config: PhotoStorageConfig): PhotoStorage {
  const client = new S3Client({
    ...(config.endpoint === undefined ? {} : { endpoint: config.endpoint }),
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    // Default checksums of the SDK sign a CRC32 of an empty body into presigned PUTs, which breaks
    // the upload; neither B2 nor MinIO needs them.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  return {
    async uploadUrl(key, now, sizeBytes, contentType = PHOTO_CONTENT_TYPE) {
      const command = new PutObjectCommand({
        Bucket: config.bucket,
        Key: key,
        ContentType: contentType,
        ...(sizeBytes === undefined ? {} : { ContentLength: sizeBytes }),
      });
      const headers: Record<string, string> = { "content-type": contentType };
      if (sizeBytes !== undefined) headers["content-length"] = String(sizeBytes);
      const url = await getSignedUrl(client, command, {
        expiresIn: UPLOAD_URL_TTL_SECONDS,
        signingDate: now,
        // Signed, not just sent: storage refuses a PUT with another type or length (ADR-0020).
        // `x-amz-checksum-sha256` is not signed until staging shows that B2 checks it (ADR-0020 п. 2).
        signableHeaders: new Set(Object.keys(headers)),
      });
      return {
        url,
        headers,
        expiresAt: new Date(now.getTime() + UPLOAD_URL_TTL_SECONDS * 1000),
      };
    },
    async putObject(key, body, contentType = PHOTO_CONTENT_TYPE) {
      await client.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          ContentLength: body.byteLength,
        }),
      );
    },
    async deleteObject(key) {
      await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
    },
    async downloadUrl(key, now, options = {}) {
      const ttl = options.ttlSeconds ?? DOWNLOAD_URL_TTL_SECONDS;
      const command = new GetObjectCommand({
        Bucket: config.bucket,
        Key: key,
        ...(options.fileName === undefined
          ? {}
          : { ResponseContentDisposition: attachmentDisposition(options.fileName) }),
      });
      const url = await getSignedUrl(client, command, { expiresIn: ttl, signingDate: now });
      return { url, expiresAt: new Date(now.getTime() + ttl * 1000) };
    },
    async objectSize(key) {
      try {
        const head = await client.send(new HeadObjectCommand({ Bucket: config.bucket, Key: key }));
        return head.ContentLength;
      } catch (err) {
        if (err instanceof S3ServiceException && err.$metadata.httpStatusCode === 404) {
          return undefined;
        }
        throw err;
      }
    },
  };
}
