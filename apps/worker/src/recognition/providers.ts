// Providers the worker can be configured with (`RECOGNITION_PROVIDER`, ADR-0113 п. 8). A real one
// is added here with its adapter after the measurement of RFC-6 stage A picks it (its own ADR).
import { createFakeProvider } from "./fake.ts";
import type { ShelfRecognitionProvider } from "./provider.ts";

export const RECOGNITION_PROVIDERS = ["off", "fake"] as const;
export type RecognitionProviderName = (typeof RECOGNITION_PROVIDERS)[number];

/** The provider by its name; `off` — none, recognition does not run. */
export function createProvider(
  name: RecognitionProviderName,
): ShelfRecognitionProvider | undefined {
  switch (name) {
    case "off":
      return undefined;
    case "fake":
      return createFakeProvider();
  }
}
