// Cancellation reasons of a project (task 3.6, ADR-0043): checks of a new reason before it is sent.
import { keyError } from "@/lib/builder/keys";

/** Limits of `CreateCancelReasonRequestInput` in admin.yaml (the test compares them). */
export const REASON_NAME_MAX = 100;
export const REASON_KEY_MAX = 50;

/** What is wrong with a new reason; `undefined` — nothing. */
export function reasonErrors(
  name: string,
  key: string,
  taken: ReadonlySet<string>,
): { name?: string; key?: string } {
  const errors: { name?: string; key?: string } = {};
  if (name.trim() === "") errors.name = "Enter a name";
  else if (name.trim().length > REASON_NAME_MAX)
    errors.name = `At most ${REASON_NAME_MAX} characters`;
  const bad = key.length > REASON_KEY_MAX ? `At most ${REASON_KEY_MAX} characters` : undefined;
  const keyProblem = bad ?? keyError(key, taken);
  if (keyProblem) errors.key = keyProblem;
  return errors;
}
