// Change summary of a publication (task 2.8, RFC-4 «Публикация», ADR-0028 п. 8): «2 questions added,
// condition changed at “Price”».
import type { components } from "@sfa/api-client";

export type ConfigChange = components["schemas"]["ConfigChange"];

const NOUN: Record<ConfigChange["kind"], [string, string]> = {
  template: ["template", "templates"],
  block: ["block", "blocks"],
  question: ["question", "questions"],
};

const KIND_ORDER: ConfigChange["kind"][] = ["template", "block", "question"];
const ACTION_ORDER: ConfigChange["action"][] = ["added", "removed", "changed"];

/** One line: counts by kind and action, then each element whose condition changed. */
export function summarizeChanges(changes: readonly ConfigChange[]): string {
  if (changes.length === 0) return "No changes against the previous version";
  const parts: string[] = [];
  for (const action of ACTION_ORDER) {
    for (const kind of KIND_ORDER) {
      // An element whose only change is a condition is named below, not counted.
      const n = changes.filter(
        (c) => c.kind === kind && c.action === action && (action !== "changed" || c.fields),
      ).length;
      if (n > 0) parts.push(`${n} ${NOUN[kind][n === 1 ? 0 : 1]} ${action}`);
    }
  }
  for (const c of changes) {
    if (c.conditions) parts.push(`condition changed at “${c.title}”`);
  }
  const text = parts.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** One change in full: `Question “Price” changed: label, condition visible_if`. */
export function describeChange(change: ConfigChange): string {
  const noun = NOUN[change.kind][0];
  const head = `${noun.charAt(0).toUpperCase()}${noun.slice(1)} “${change.title}” ${change.action}`;
  const details = [
    ...(change.fields ?? []),
    ...(change.conditions ?? []).map((c) => `condition ${c}`),
  ];
  return details.length > 0 ? `${head}: ${details.join(", ")}` : head;
}
