// Cancellation reasons of a project (task 3.6, ADR-0043): checks of a new reason before it is sent.

import { t } from "@/i18n";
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
  const k = t().keys;
  if (name.trim() === "") errors.name = k.enterName;
  else if (name.trim().length > REASON_NAME_MAX) errors.name = k.tooLong(REASON_NAME_MAX);
  const bad = key.length > REASON_KEY_MAX ? k.tooLong(REASON_KEY_MAX) : undefined;
  const keyProblem = bad ?? keyError(key, taken);
  if (keyProblem) errors.key = keyProblem;
  return errors;
}
