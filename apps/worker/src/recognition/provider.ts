// The boundary between the worker and a shelf recognition provider (RFC-6 «Провайдер», ADR-0113
// п. 1–3). The provider is not chosen yet: an LLM, an own model or an IR vendor will each be one
// adapter behind this interface. The worker owns everything around it — which photos, the limit,
// retries, checking the answer and matching its brands — so an adapter only translates the request
// into its service's call and the service's answer into `RecognitionResponse`.
import type { RecognitionRequest } from "@sfa/config";

/** One photo of the request: the JPEG from storage, as the device compressed it (RFC-1 «Фото»). */
export interface RecognitionImage {
  photoId: string;
  contentType: "image/jpeg";
  bytes: Uint8Array;
}

/**
 * What a call gives back. `done` — the answer, not trusted yet: the worker checks it against
 * `RecognitionResponse` of the contract. `pending` — an asynchronous service took the job: the
 * worker keeps `ticket` in the row and calls `poll` after `retryAfterSeconds`, without holding a
 * slot of the queue meanwhile.
 */
export type RecognitionOutcome =
  | { state: "done"; response: unknown }
  | { state: "pending"; ticket: string; retryAfterSeconds: number };

export interface ShelfRecognitionProvider {
  /** Kept with every result (`shelf_recognition.provider`), with the model of the answer. */
  readonly name: string;
  /**
   * Sends one question in a visit: every photo in one call (RFC-6 «Метрика»). `request.request_id`
   * is the idempotency key, if the service takes one. Must give up when `signal` aborts.
   */
  recognize(
    request: RecognitionRequest,
    images: readonly RecognitionImage[],
    signal: AbortSignal,
  ): Promise<RecognitionOutcome>;
  /** Asks for a job `recognize` left pending; only an asynchronous provider has it. */
  poll?(ticket: string, signal: AbortSignal): Promise<RecognitionOutcome>;
}

/**
 * A failure the adapter understood. `retryable` — worth another attempt (a timeout, 429, 5xx);
 * otherwise the request itself is refused (bad input, content policy, unknown ticket) and the
 * question is `failed` at once. Any other error is retried.
 */
export class RecognitionProviderError extends Error {
  readonly retryable: boolean;
  constructor(message: string, options: { retryable: boolean; cause?: unknown }) {
    super(message, { cause: options.cause });
    this.name = "RecognitionProviderError";
    this.retryable = options.retryable;
  }
}

/** The answer does not match the contract; retried, since the next answer may (an LLM). */
export class InvalidRecognitionResponse extends Error {
  readonly issues: string[];
  constructor(issues: string[]) {
    super(`recognition response does not match the contract: ${issues.slice(0, 5).join("; ")}`);
    this.name = "InvalidRecognitionResponse";
    this.issues = issues;
  }
}
