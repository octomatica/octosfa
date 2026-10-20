/** A refused API request: status, the `message` of ErrorResponse and the whole error body. */
export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, message: string, body?: unknown) {
    super(message || `Request failed (${status})`);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

/** The body of a successful response, or ApiError (openapi-fetch result). */
export function unwrap<T>(result: {
  data?: T;
  error?: { message?: string } | undefined;
  response: Response;
}): T {
  if (result.data !== undefined) return result.data;
  throw new ApiError(result.response.status, result.error?.message ?? "", result.error);
}

/** Errors of a create form, by field; `form` — not about a field. */
export interface FormErrors {
  name?: string;
  /** Key of a SKU list (task 2.5). */
  key?: string;
  timezone?: string;
  form?: string;
}

const CANNOT_REACH = "Cannot reach the server. Check your connection and try again.";

/** Shows a refused create request next to the field it is about. */
export function formErrors(err: unknown): FormErrors {
  if (!(err instanceof ApiError)) return { form: CANNOT_REACH };
  if (err.status === 409) return { name: err.message };
  if (err.status === 400 && /timezone/i.test(err.message))
    return { timezone: "Not an IANA time zone, e.g. Europe/Warsaw" };
  if (err.status === 400 && /name/i.test(err.message)) return { name: "Invalid name" };
  return { form: err.message };
}

/** Text of a refused request: the API's message, or that the server is out of reach. */
export const errorText = (err: unknown) => (err instanceof ApiError ? err.message : CANNOT_REACH);

export { CANNOT_REACH };
