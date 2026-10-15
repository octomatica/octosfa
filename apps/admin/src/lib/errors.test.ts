import { describe, expect, test } from "vitest";
import { ApiError, CANNOT_REACH, formErrors, unwrap } from "./errors";

describe("unwrap", () => {
  test("returns the body of a success, throws ApiError with the API message otherwise", () => {
    const response = new Response(null, { status: 409 });
    expect(unwrap({ data: [1], response: new Response() })).toEqual([1]);
    expect(() => unwrap({ error: { message: "Taken" }, response })).toThrow(
      expect.objectContaining({ status: 409, message: "Taken" }),
    );
    expect(() => unwrap({ response: new Response(null, { status: 500 }) })).toThrow(
      "Request failed (500)",
    );
  });
});

describe("formErrors", () => {
  test.each([
    [
      new ApiError(409, "A client with this name already exists"),
      { name: "A client with this name already exists" },
    ],
    [
      new ApiError(400, "body/timezone Not an IANA time zone, e.g. Europe/Warsaw"),
      { timezone: "Not an IANA time zone, e.g. Europe/Warsaw" },
    ],
    [new ApiError(400, "body/name Too big"), { name: "Invalid name" }],
    [new ApiError(403, "Platform admin only"), { form: "Platform admin only" }],
    [new TypeError("Failed to fetch"), { form: CANNOT_REACH }],
  ])("%s", (err, expected) => {
    expect(formErrors(err)).toEqual(expected);
  });
});
