// Attachments of the messenger (task M.5, ADR-0100 п. 6, ADR-0104): which files are taken, their
// limits and keys in the bucket, and the view of an attachment with its download links. Links are
// signed locally (no request to storage), only in answers that checked membership of the chat.
// Types only from `visits`: `projects` loads this module while `visits` may still be loading.
import type { PhotoStorage } from "../visits/index.ts";
import type { AttachmentKind, AttachmentRow } from "./repository.ts";

/** ADR-0104 п. 4: the type of a file decides its kind and the extension of its key. */
const TYPES = {
  "image/jpeg": { kind: "photo", extension: "jpg" },
  "application/pdf": { kind: "file", extension: "pdf" },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {
    kind: "file",
    extension: "xlsx",
  },
  "application/vnd.ms-excel": { kind: "file", extension: "xls" },
  "text/csv": { kind: "file", extension: "csv" },
} as const satisfies Record<string, { kind: AttachmentKind; extension: string }>;

export type AttachmentContentType = keyof typeof TYPES;

export const ATTACHMENT_CONTENT_TYPES = Object.keys(TYPES) as [
  AttachmentContentType,
  ...AttachmentContentType[],
];

/** At most this many attachments in a message (ADR-0100 п. 6, ADR-0101 п. 6). */
export const MAX_ATTACHMENTS = 10;

/** A photo of a chat: the limit of a visit photo, `PHOTO_MAX_BYTES` (ADR-0020, a test keeps them equal). */
export const CHAT_PHOTO_MAX_BYTES = 2 * 1024 * 1024;

/** A file of a chat: up to 20 MB (ADR-0100 п. 6). */
export const FILE_MAX_BYTES = 20 * 1024 * 1024;

/** Up to 255 characters, as the table takes (ADR-0101 п. 6). */
export const FILE_NAME_MAX_LENGTH = 255;

export const attachmentKind = (type: AttachmentContentType): AttachmentKind => TYPES[type].kind;

/** A photo — the limit of a visit photo (ADR-0020), a file — 20 MB. */
export const maxBytes = (kind: AttachmentKind): number =>
  kind === "photo" ? CHAT_PHOTO_MAX_BYTES : FILE_MAX_BYTES;

/** `{project}/chat/{chat}/{attachment}.{ext}` (ADR-0104 п. 4). */
export const attachmentKey = (
  projectId: string,
  chatId: string,
  attachmentId: string,
  type: AttachmentContentType,
): string => `${projectId}/chat/${chatId}/${attachmentId}.${TYPES[type].extension}`;

/** `…/{attachment}.jpg` → `…/{attachment}_400.jpg`: next to the original, as the worker writes it. */
export const thumbKey = (storageKey: string): string =>
  storageKey.endsWith(".jpg") ? `${storageKey.slice(0, -".jpg".length)}_400.jpg` : storageKey;

export interface AttachmentView {
  id: string;
  kind: AttachmentKind;
  contentType: string;
  sizeBytes: number;
  fileName: string;
  /** The file is gone or going: deleted by retention, or past its term. */
  deleted: boolean;
  /** The original; a file is saved under its name. `null` — deleted, or no links asked for. */
  url: string | null;
  /** A photo: its thumbnail, the original until the worker made it. A file — `null`. */
  previewUrl: string | null;
  linksExpireAt: Date | null;
}

/** Links of the views: storage and the clock; absent — views without links. */
export interface Links {
  storage: PhotoStorage | undefined;
  now: Date;
}

export async function attachmentView(row: AttachmentRow, links?: Links): Promise<AttachmentView> {
  const deleted = row.deletedAt !== null || (links !== undefined && row.expiresAt <= links.now);
  const view: AttachmentView = {
    id: row.id,
    kind: row.kind,
    contentType: row.contentType,
    sizeBytes: row.sizeBytes,
    fileName: row.fileName,
    deleted,
    url: null,
    previewUrl: null,
    linksExpireAt: null,
  };
  const storage = links?.storage;
  if (deleted || !links || !storage) return view;
  const original = await storage.downloadUrl(
    row.storageKey,
    links.now,
    row.kind === "file" ? { fileName: row.fileName } : {},
  );
  const preview =
    row.kind !== "photo"
      ? null
      : row.thumbAt === null
        ? original
        : await storage.downloadUrl(thumbKey(row.storageKey), links.now);
  return {
    ...view,
    url: original.url,
    previewUrl: preview?.url ?? null,
    linksExpireAt: original.expiresAt,
  };
}
