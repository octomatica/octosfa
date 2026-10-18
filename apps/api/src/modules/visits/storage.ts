// Photo files in S3-compatible object storage (RFC-1 «Фото»): MinIO locally and in CI, Backblaze B2
// on staging (task 1.13). Files never pass through the API: the device uploads them by a presigned
// PUT, the API only signs links and checks the stored object.
import {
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
  /** Presigned PUT of `key`, valid for UPLOAD_URL_TTL_SECONDS from `now`. */
  uploadUrl(key: string, now: Date): Promise<UploadUrl>;
  /** Size in bytes of the stored object (HEAD); `undefined` if there is no such object. */
  objectSize(key: string): Promise<number | undefined>;
  /** Presigned GET of `key`, valid for DOWNLOAD_URL_TTL_SECONDS from `now`. */
  downloadUrl(key: string, now: Date): Promise<DownloadUrl>;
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
    async uploadUrl(key, now) {
      const command = new PutObjectCommand({
        Bucket: config.bucket,
        Key: key,
        ContentType: PHOTO_CONTENT_TYPE,
      });
      const url = await getSignedUrl(client, command, {
        expiresIn: UPLOAD_URL_TTL_SECONDS,
        signingDate: now,
        // Signed, not just sent: storage refuses a PUT with another type.
        signableHeaders: new Set(["content-type"]),
      });
      return {
        url,
        headers: { "content-type": PHOTO_CONTENT_TYPE },
        expiresAt: new Date(now.getTime() + UPLOAD_URL_TTL_SECONDS * 1000),
      };
    },
    async downloadUrl(key, now) {
      const command = new GetObjectCommand({ Bucket: config.bucket, Key: key });
      const url = await getSignedUrl(client, command, {
        expiresIn: DOWNLOAD_URL_TTL_SECONDS,
        signingDate: now,
      });
      return { url, expiresAt: new Date(now.getTime() + DOWNLOAD_URL_TTL_SECONDS * 1000) };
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
