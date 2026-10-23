// The import file of the catalog (CSV or XLSX, base64 in JSON) for the imports of other modules that
// must not load `catalog` themselves: users of a project (task 4.3, ADR-0052) get it from the app
// wiring, because `catalog` already depends on `projects`.

import { messages } from "../../i18n/index.ts";
import { decodeFile, importFile, MAX_BASE64 } from "./routes.ts";
import { FileError, type FileFormat, readTable, type Table } from "./table.ts";

export const importFiles = {
  /** Fields of the request body: `format` and `content_base64`. */
  request: importFile,
  /** Body limit of an import route, besides the other fields. */
  maxBase64: MAX_BASE64,
  decode(contentBase64: string): { ok: true; value: Buffer } | { ok: false; message: string } {
    const content = decodeFile(contentBase64);
    if (content.ok) return content;
    return {
      ok: false,
      message: content.reason === "invalid_file" ? content.message : messages().file.notAFile,
    };
  },
  /** The table of the file, or why it cannot be read; the message is safe to show. */
  async read(
    format: FileFormat,
    content: Buffer,
  ): Promise<{ ok: true; value: Table } | { ok: false; message: string }> {
    try {
      return { ok: true, value: await readTable(format, content) };
    } catch (err) {
      if (err instanceof FileError) return { ok: false, message: err.message };
      throw err;
    }
  },
};
