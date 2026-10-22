// The 400 px thumbnail of a photo (RFC-5 «Фотоотчёт», ADR-0067 п. 2).
import sharp from "sharp";

/** Longest side of a thumbnail (RFC-5). */
export const THUMB_SIZE = 400;

/** `{project}/{yyyy}/{mm}/{visit}/{photo}.jpg` → `…/{photo}_400.jpg`: next to the original. */
export function thumbKey(storageKey: string): string {
  return storageKey.endsWith(".jpg")
    ? `${storageKey.slice(0, -".jpg".length)}_${THUMB_SIZE}.jpg`
    : `${storageKey}_${THUMB_SIZE}`;
}

/**
 * A JPEG that fits in 400 × 400, turned upright by its EXIF orientation and never enlarged. sharp
 * writes no metadata unless asked, so the GPS of a gallery photo does not reach the thumbnail.
 */
export async function renderThumbnail(original: Uint8Array): Promise<Buffer> {
  return sharp(original)
    .rotate()
    .resize({ width: THUMB_SIZE, height: THUMB_SIZE, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 75, mozjpeg: true })
    .toBuffer();
}
