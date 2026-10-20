// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { REASON_KEY_MAX, REASON_NAME_MAX, reasonErrors } from "./cancel-reasons";

test("limits match CreateCancelReasonRequestInput of admin.yaml", () => {
  const doc = parse(
    readFileSync(new URL("../../../../contracts/openapi/admin.yaml", import.meta.url), "utf8"),
  );
  const props = doc.components.schemas.CreateCancelReasonRequestInput.properties;
  expect(props.name.maxLength).toBe(REASON_NAME_MAX);
  expect(props.key.maxLength).toBe(REASON_KEY_MAX);
  expect(props.key.pattern).toBe("^[a-z][a-z0-9_]*$");
});

test("what is wrong with a new reason", () => {
  expect(reasonErrors("X", "x", new Set())).toEqual({});
  expect(reasonErrors("  ", "x", new Set()).name).toBe("Enter a name");
  expect(reasonErrors("x".repeat(REASON_NAME_MAX + 1), "x", new Set()).name).toBe(
    `At most ${REASON_NAME_MAX} characters`,
  );
  expect(reasonErrors("X", "x".repeat(REASON_KEY_MAX + 1), new Set()).key).toBe(
    `At most ${REASON_KEY_MAX} characters`,
  );
  expect(reasonErrors("X", "", new Set()).key).toBe("Enter a key");
  expect(reasonErrors("X", "no_access", new Set(["no_access"])).key).toBe(
    "This key is already used here",
  );
});
