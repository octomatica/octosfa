import { randomBytes } from "node:crypto";

/**
 * Throwaway secret for a test run: generated, never a literal in the repository (literals look
 * like leaked keys to the secret scan in CI and teach copy-paste of fixed secrets).
 */
export function testSecret(label: string): string {
  return `${label}-${randomBytes(16).toString("hex")}`;
}
