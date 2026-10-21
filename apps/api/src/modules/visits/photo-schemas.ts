// Request and response schemas of a photo upload (RFC-1 «Фото», ADR-0018, ADR-0020): the photos of
// a visit here, the example photo of a task in `tasks` (ADR-0054 п. 5) — the same contract.
import { z } from "zod";
import type { PhotoRejectionCode } from "./service.ts";

/**
 * Codes of `PhotoRejected`. Closed: a new value in the enum of a response is breaking for oasdiff
 * (`response-property-enum-value-added`), a new refusal gets a response schema of its own, as
 * `too_large` (`PhotoTooLarge`, ADR-0020).
 */
export const PHOTO_REJECTION_CODES = [
  "photo_not_found",
  "not_uploaded",
  "size_mismatch",
  "conflict",
] as const satisfies readonly PhotoRejectionCode[];

/**
 * 404 and 409 of a photo (ADR-0018): `not_uploaded` and `size_mismatch` — upload the file again
 * (new `upload-url`, PUT, `complete`), at most 5 times; `photo_not_found` and `conflict` — the photo
 * is rejected for good.
 */
export const PhotoRejected = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    code: z.enum(PHOTO_REJECTION_CODES),
  })
  .meta({ id: "PhotoRejected" });

/**
 * 422 of a photo (ADR-0020): the file is larger than the limit — declared to `upload-url`, or
 * stored and then deleted by `complete`. Rejected for good: uploading again does not help.
 */
export const PhotoTooLarge = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    code: z.enum(["too_large"]),
  })
  .meta({ id: "PhotoTooLarge" });

export const PhotoUploadUrl = z
  .object({
    /**
     * true — the photo is already uploaded (the answer of `complete` was lost): nothing to upload,
     * do not send `complete`; `url`, `headers` and `expires_at` are absent. false — they are present.
     */
    uploaded: z.boolean(),
    /** Presigned PUT of the file (S3-compatible), valid until `expires_at`; with `uploaded: false`. */
    url: z.url().optional(),
    /** Headers the PUT must carry exactly: they are signed; with `uploaded: false`. */
    headers: z.record(z.string(), z.string()).optional(),
    /** Expiry of the link; with `uploaded: false`. */
    expires_at: z.iso.datetime().optional(),
  })
  .meta({
    id: "PhotoUploadUrl",
    description:
      "uploaded: false — url, headers and expires_at are present; uploaded: true — the photo is already uploaded, they are absent (ADR-0018)",
  });

export const PhotoUploadComplete = z
  .object({
    size_bytes: z.number().int().min(1),
    /** SHA-256 of the file, hex. */
    sha256: z
      .string()
      .regex(/^[0-9a-fA-F]{64}$/)
      .transform((s) => s.toLowerCase()),
  })
  .meta({ id: "PhotoUploadComplete" });

export const PhotoUploaded = z
  .object({
    photo_id: z.uuid(),
    uploaded_at: z.iso.datetime(),
    /** Upload time + photo retention of the project. */
    expires_at: z.iso.datetime(),
  })
  .meta({ id: "PhotoUploaded" });
