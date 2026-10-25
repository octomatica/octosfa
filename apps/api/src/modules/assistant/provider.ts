// The model behind the assistant (ADR-0122 п. 2, 3, 11): Claude through the official SDK. The rest
// of the module sees only `AssistantProvider`, so the tests run on a fake one and never reach the
// network.
import Anthropic from "@anthropic-ai/sdk";

/** A turn of the conversation, as the admin keeps it (ADR-0122 п. 6: never on the server). */
export interface Turn {
  role: "user" | "assistant";
  text: string;
}

export interface AnswerRequest {
  /** The fixed part: instruction and articles of the language, cached by the provider. */
  prefix: string;
  /** What changes per request: the roles of the user and the current screen. */
  context: string;
  /** Earlier turns and the question last. */
  turns: Turn[];
  signal: AbortSignal;
}

export interface Usage {
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
}

/** Why the answer ended: complete, cut at the token limit, or declined by the provider. */
export type AnswerEnd = "complete" | "truncated" | "refused";

export type ProviderEvent =
  | { type: "text"; text: string }
  | { type: "end"; end: AnswerEnd; usage: Usage };

/**
 * A failure of the provider: `key` — the API key is refused (401/403, an alert like other secrets,
 * ADR-0092); `unavailable` — anything else (429 or 5xx after the retries, timeout, network).
 */
export class ProviderError extends Error {
  readonly kind: "key" | "unavailable";

  constructor(kind: "key" | "unavailable", message: string) {
    super(message);
    this.name = "ProviderError";
    this.kind = kind;
  }
}

export interface AssistantProvider {
  /** The model answering, for the log line. */
  readonly model: string;
  /** The answer as it is written; throws {@link ProviderError}. */
  answer(request: AnswerRequest): AsyncIterable<ProviderEvent>;
}

/** Tokens of an answer, the thinking of the model included (it cannot be turned off). */
export const MAX_ANSWER_TOKENS = 4_000;
export const PROVIDER_TIMEOUT_MS = 30_000;
export const PROVIDER_RETRIES = 2;

export interface ClaudeOptions {
  /** Secret of the environment (`ANTHROPIC_API_KEY`): never logged. */
  apiKey: string;
  model: string;
  /** Tests: another address of the API, and fewer retries. */
  baseURL?: string | undefined;
  maxRetries?: number | undefined;
}

export function claudeProvider(options: ClaudeOptions): AssistantProvider {
  const client = new Anthropic({
    apiKey: options.apiKey,
    timeout: PROVIDER_TIMEOUT_MS,
    maxRetries: options.maxRetries ?? PROVIDER_RETRIES,
    // The SDK logs pieces of answers and, at `ANTHROPIC_LOG=debug`, whole requests: not ours to log
    // (ADR-0122 п. 6).
    logLevel: "off",
    ...(options.baseURL ? { baseURL: options.baseURL } : {}),
  });
  return {
    model: options.model,
    async *answer(request) {
      try {
        const stream = client.messages.stream(
          {
            model: options.model,
            max_tokens: MAX_ANSWER_TOKENS,
            // Simple questions over a given text: no deep reasoning needed (ADR-0122 п. 2).
            output_config: { effort: "low" },
            system: [
              {
                type: "text",
                text: request.prefix,
                // One entry for the whole platform per language while questions come at least
                // hourly (ADR-0122 п. 3).
                cache_control: { type: "ephemeral", ttl: "1h" },
              },
              { type: "text", text: request.context },
            ],
            messages: request.turns.map((t) => ({ role: t.role, content: t.text })),
          },
          { signal: request.signal },
        );
        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta")
            yield { type: "text", text: event.delta.text };
        }
        const message = await stream.finalMessage();
        yield {
          type: "end",
          end:
            message.stop_reason === "refusal"
              ? "refused"
              : message.stop_reason === "max_tokens"
                ? "truncated"
                : "complete",
          usage: {
            input: message.usage.input_tokens,
            cacheRead: message.usage.cache_read_input_tokens ?? 0,
            cacheWrite: message.usage.cache_creation_input_tokens ?? 0,
            output: message.usage.output_tokens,
          },
        };
      } catch (err) {
        throw providerError(err);
      }
    },
  };
}

/** The error of the SDK as a {@link ProviderError}: its status only, never the request. */
export function providerError(err: unknown): unknown {
  if (err instanceof ProviderError || err instanceof Anthropic.APIUserAbortError) return err;
  if (
    err instanceof Anthropic.AuthenticationError ||
    err instanceof Anthropic.PermissionDeniedError
  )
    return new ProviderError("key", `assistant provider refused the API key (${err.status})`);
  if (err instanceof Anthropic.APIError)
    return new ProviderError(
      "unavailable",
      `assistant provider failed (${err.status ?? "network"})`,
    );
  return err;
}
