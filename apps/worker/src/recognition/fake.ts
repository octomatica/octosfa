// A provider that sends nothing anywhere (ADR-0113 п. 8): facings derived from the request id, so
// the pipeline, the reports and the admin screens can be built and shown on staging before a real
// provider is chosen. Never in production: its numbers mean nothing.
import { createHash, randomUUID } from "node:crypto";
import type { RecognitionRequest, RecognitionResponse } from "@sfa/config";
import {
  type RecognitionOutcome,
  RecognitionProviderError,
  type ShelfRecognitionProvider,
} from "./provider.ts";

/** An image smaller than this is «not a shelf»: lets tests and staging show unusable photos. */
export const FAKE_MIN_BYTES = 1024;

export interface FakeProviderOptions {
  /** Answer `pending` and then this many polls more, like an asynchronous service. */
  pendingPolls?: number;
}

export function createFakeProvider(options: FakeProviderOptions = {}): ShelfRecognitionProvider {
  const pendingPolls = options.pendingPolls ?? 0;
  // Jobs of the asynchronous mode live in memory: a restart loses them, and the poll is refused —
  // as a real service would refuse a ticket it does not know.
  const jobs = new Map<string, { response: RecognitionResponse; polls: number }>();
  return {
    name: "fake",
    async recognize(request, images, signal): Promise<RecognitionOutcome> {
      signal.throwIfAborted();
      const small = new Set(
        images.filter((i) => i.bytes.byteLength < FAKE_MIN_BYTES).map((i) => i.photoId),
      );
      const response = answer(request, small);
      if (pendingPolls === 0) return { state: "done", response };
      const ticket = randomUUID();
      jobs.set(ticket, { response, polls: pendingPolls });
      return { state: "pending", ticket, retryAfterSeconds: 1 };
    },
    async poll(ticket, signal): Promise<RecognitionOutcome> {
      signal.throwIfAborted();
      const job = jobs.get(ticket);
      if (!job) throw new RecognitionProviderError("unknown ticket", { retryable: false });
      job.polls -= 1;
      if (job.polls > 0) return { state: "pending", ticket, retryAfterSeconds: 1 };
      jobs.delete(ticket);
      return { state: "done", response: job.response };
    },
  };
}

function answer(request: RecognitionRequest, small: Set<string>): RecognitionResponse {
  const seed = createHash("sha256").update(request.request_id).digest();
  let i = 0;
  const next = (n: number) => (seed[i++ % seed.length] as number) % n;
  const photos = request.photos.map(({ photo_id }) =>
    small.has(photo_id)
      ? { photo_id, usable: false, issues: ["not_shelf" as const] }
      : { photo_id, usable: true, issues: [] },
  );
  const usable = photos.some((p) => p.usable);
  return {
    status: !usable ? "bad_photo" : photos.every((p) => p.usable) ? "ok" : "partial",
    brands: usable
      ? [
          ...request.own_brands.map((brand) => ({ brand, facings: 1 + next(8) })),
          ...request.competitor_brands.map((brand) => ({ brand, facings: next(6) })),
        ]
      : [],
    other_facings: usable ? next(4) : 0,
    photos,
    model: "fake-1",
    prompt_version: "fake",
  };
}
