// The ZIP archive of photos (RFC-5 «Фотоотчёт», ADR-0074 п. 5): originals from the photo bucket,
// one at a time, named `date_outlet_question_N.jpg`; JPEG is stored without compression (it does
// not shrink). yazl writes the archive as a stream, so neither photos nor the archive sit in memory.
import { once } from "node:events";
import type { Readable } from "node:stream";
import yazl from "yazl";

export const ZIP_TYPE = "application/zip";

export interface PhotoRow {
  visit_date: string;
  outlet_name: string;
  question_key: string;
  storage_key: string;
}

/** A part of a file name without characters that file systems refuse; at most 60 characters. */
export function namePart(text: string): string {
  const cleaned = text
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/ /g, "-")
    .slice(0, 60);
  return cleaned === "" ? "-" : cleaned;
}

/** Names photos in order: N counts the named photos of the same date, outlet and question. */
export function photoNamer(): (row: Omit<PhotoRow, "storage_key">) => string {
  const seen = new Map<string, number>();
  return (r) => {
    const prefix = `${r.visit_date}_${namePart(r.outlet_name)}_${namePart(r.question_key)}`;
    const n = (seen.get(prefix.toLowerCase()) ?? 0) + 1;
    seen.set(prefix.toLowerCase(), n);
    return `${prefix}_${n}.jpg`;
  };
}

/** Names of photos that are all packed. */
export function photoNames(rows: readonly Omit<PhotoRow, "storage_key">[]): string[] {
  return rows.map(photoNamer());
}

export interface ZipInput {
  photos: PhotoRow[];
  /** The original; `undefined` — not in storage (deleted by retention): left out. */
  open(key: string): Promise<Readable | undefined>;
  /** Photos handled so far, after each one. */
  onPhoto?: (done: number) => Promise<void> | void;
}

export interface ZipArchive {
  /** The archive as it is written. */
  output: NodeJS.ReadableStream;
  /** Resolves with the number of photos packed once the archive is complete. */
  done: Promise<{ packed: number; missing: number }>;
  /**
   * Stops the archive (its consumer failed, e.g. the upload): the photo being read and the output
   * are destroyed, `done` rejects with `err` instead of waiting for a reader forever.
   */
  abort(err: Error): void;
}

export function writeZip(input: ZipInput, mtime = new Date()): ZipArchive {
  const zip = new yazl.ZipFile();
  const name = photoNamer();
  let aborted: Error | undefined;
  let current: Readable | undefined;
  const done = (async () => {
    let packed = 0;
    let missing = 0;
    try {
      for (const [i, photo] of input.photos.entries()) {
        if (aborted !== undefined) throw aborted;
        const stream = await input.open(photo.storage_key);
        if (aborted !== undefined) {
          stream?.destroy();
          throw aborted;
        }
        if (stream === undefined) {
          missing += 1;
        } else {
          // One photo at a time: the next one is fetched when yazl has read this one.
          current = stream;
          const ended = once(stream, "end");
          zip.addReadStream(stream, name(photo), { compress: false, mtime });
          await ended;
          current = undefined;
          packed += 1;
        }
        await input.onPhoto?.(i + 1);
      }
    } catch (err) {
      // The consumer of the output sees the failure instead of waiting for the end forever.
      current?.destroy();
      (zip.outputStream as Readable).destroy(err as Error);
      throw err;
    }
    zip.end();
    return { packed, missing };
  })();
  // `done` is awaited by the caller; a rejection before that is not an unhandled one.
  done.catch(() => {});
  return {
    output: zip.outputStream,
    done,
    abort(err) {
      if (aborted !== undefined) return;
      aborted = err;
      // `once(stream, "end")` rejects on the error event of the destroyed photo.
      current?.destroy(err);
      // Without an error: its consumer is gone, an error event nobody listens to would crash.
      (zip.outputStream as Readable).destroy();
    },
  };
}
