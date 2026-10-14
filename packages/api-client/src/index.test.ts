import { expect, test } from "vitest";
import { packageName } from "./index";

test("package exposes its name", () => {
  expect(packageName).toBe("@sfa/api-client");
});
