/** A refused API request: status and the `message` of ErrorResponse. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message || `Request failed (${status})`);
    this.name = "ApiError";
    this.status = status;
  }
}

/** The body of a successful response, or ApiError (openapi-fetch result). */
export function unwrap<T>(result: {
  data?: T;
  error?: { message?: string } | undefined;
  response: Response;
}): T {
  if (result.data !== undefined) return result.data;
  throw new ApiError(result.response.status, result.error?.message ?? "");
}

/** Errors of a create form, by field; `form` — not about a field. */
export interface FormErrors {
  name?: string;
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

export { CANNOT_REACH };
