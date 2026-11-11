// Opaque cursor of a pull stream (ADR-0019 п. 2): base64url of JSON `{v, seq, scope}`, plus `id`
// in a stream whose numbers repeat across records (ADR-0131 п. 5). Not signed: a forged cursor
// gives the client only its own scope.
import { z } from "zod";

export interface Cursor {
  /** Version of the stream's format and scope rules (ADR-0019 п. 8). */
  v: number;
  /** Last `change_seq` given out. */
  seq: number;
  /** Fingerprint of the scope the cursor was given for. */
  scope: number;
  /**
   * Id of the last record given out with `seq`, in a stream ordered by `(seq, id)`; missing —
   * none with `seq` yet, or a stream ordered by `seq` alone.
   */
  id?: string | undefined;
}

/** Longer than any cursor this server gives out: not even decoded. */
const MAX_LENGTH = 256;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

const CursorShape = z.strictObject({
  v: z.number().int().min(1),
  seq: z.number().int().min(0),
  scope: z.number().int().min(0),
  id: z.uuid().optional(),
});

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

/** The cursor, or `undefined` if it is not one this server gave out (the caller: `scope_changed`). */
export function decodeCursor(text: string): Cursor | undefined {
  if (text.length > MAX_LENGTH || !BASE64URL.test(text)) return undefined;
  try {
    const parsed = CursorShape.safeParse(
      JSON.parse(Buffer.from(text, "base64url").toString("utf8")),
    );
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}
