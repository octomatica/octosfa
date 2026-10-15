import { Writable } from "node:stream";

/** In-memory pino destination: every written line, raw and parsed. */
export class LogSink extends Writable {
  readonly raw: string[] = [];

  override _write(chunk: Buffer, _enc: BufferEncoding, done: () => void): void {
    this.raw.push(...chunk.toString("utf8").split("\n").filter(Boolean));
    done();
  }

  get lines(): Record<string, unknown>[] {
    return this.raw.map((line) => JSON.parse(line) as Record<string, unknown>);
  }

  get text(): string {
    return this.raw.join("\n");
  }
}
