// @vitest-environment node
// Releases of the mobile app in the admin (task 7.7): labels, the form and its checks, the bodies of
// the requests, refusals next to their field; the limits are those of admin.yaml.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import {
  type AppRelease,
  BUILD_MAX,
  createRequest,
  firstLine,
  formValues,
  hasMoreNotes,
  minimumConfirmation,
  minimumConfirmationText,
  NOTES_MAX_LENGTH,
  needUpdateText,
  PLATFORMS,
  platformsText,
  releaseDateText,
  releaseFormErrors,
  STATUSES,
  today,
  updateRequest,
  VERSION_PATTERN,
  validateReleaseForm,
} from "./app-versions";
import { ApiError, CANNOT_REACH } from "./errors";

const schemas = parse(
  readFileSync(new URL("../../../../contracts/openapi/admin.yaml", import.meta.url), "utf8"),
).components.schemas;

const release = (overrides: Partial<AppRelease> = {}): AppRelease => ({
  id: "0f000000-0000-4000-8000-000000000001",
  version: "1.1.0",
  build: 45,
  platforms: ["android", "ios"],
  status: "released",
  released_at: "2026-10-20",
  notes: "Faster sync\n\n- Fixed photo upload",
  min_supported: false,
  play_store_url: null,
  app_store_url: null,
  created_at: "2026-10-20T08:00:00.000Z",
  updated_at: "2026-10-20T08:00:00.000Z",
  latest: true,
  devices_on_version: 2,
  devices_below_version: 3,
  ...overrides,
});

describe("limits", () => {
  test("are those of CreateAppReleaseRequestInput", () => {
    const input = schemas.CreateAppReleaseRequestInput.properties;
    expect(VERSION_PATTERN.source).toBe(input.version.pattern);
    expect(BUILD_MAX).toBe(input.build.maximum);
    expect(input.build.minimum).toBe(1);
    expect(NOTES_MAX_LENGTH).toBe(input.notes.maxLength);
    expect([...PLATFORMS]).toEqual(input.platforms.items.enum);
    expect([...STATUSES]).toEqual(input.status.enum);
  });
});

describe("texts", () => {
  test("platforms in a fixed order", () => {
    expect(platformsText(["ios", "android"])).toBe("Android, iOS");
    expect(platformsText(["ios"])).toBe("iOS");
  });

  test("release date as written, no time zone", () => {
    expect(releaseDateText("2026-10-01")).toBe("1 Oct 2026");
    expect(releaseDateText(null)).toBe("—");
  });

  test("the first line of the notes as plain text", () => {
    expect(firstLine("\n## What's new\nMore")).toBe("What's new");
    expect(firstLine("- **Faster** sync with [details](https://example.test)")).toBe(
      "Faster sync with details",
    );
    expect(firstLine("1. `Photos` upload _in the background_")).toBe(
      "Photos upload in the background",
    );
    expect(firstLine("")).toBe("");
    expect(hasMoreNotes("One line\n")).toBe(false);
    expect(hasMoreNotes("One\nTwo")).toBe(true);
  });

  test("devices that need an update", () => {
    expect(needUpdateText(1)).toBe("1 device needs an update");
    expect(needUpdateText(3)).toBe("3 devices need an update");
  });

  test("the confirmation of a new minimum", () => {
    expect(minimumConfirmationText(0, "1.1.0")).toBe("No device in use is older than 1.1.0.");
    expect(minimumConfirmationText(1, "1.1.0")).toBe(
      "1 device in use is older than 1.1.0. It sends its data first, then new visits cannot be started on it until the app is updated.",
    );
    expect(minimumConfirmationText(3, "1.1.0")).toMatch(/^3 devices in use are older .* on them /);
  });
});

describe("form", () => {
  const values = (overrides = {}) => ({ ...formValues(release()), ...overrides });

  test("a new release: both platforms, testing, today", () => {
    expect(formValues(undefined, new Date(2026, 9, 5))).toEqual({
      version: "",
      build: "",
      platforms: ["android", "ios"],
      status: "testing",
      releasedAt: "2026-10-05",
      notes: "",
      minSupported: false,
    });
    expect(today(new Date(2026, 0, 31))).toBe("2026-01-31");
  });

  test("an existing release as it is", () => {
    expect(formValues(release({ released_at: null, status: "testing" }))).toMatchObject({
      version: "1.1.0",
      build: "45",
      status: "testing",
      releasedAt: "",
    });
  });

  test("checks", () => {
    expect(validateReleaseForm(values())).toEqual({});
    expect(validateReleaseForm(values({ version: "", build: "" }))).toEqual({
      version: "Version is required",
      build: "Build is required",
    });
    expect(validateReleaseForm(values({ version: "01.2.0" })).version).toMatch(/MAJOR/);
    expect(validateReleaseForm(values({ version: "1.2.0+3" })).version).toMatch(/MAJOR/);
    for (const build of ["0", "1.5", "x", String(BUILD_MAX + 1)])
      expect(validateReleaseForm(values({ build })).build).toMatch(/whole number/);
    expect(validateReleaseForm(values({ platforms: [] })).platforms).toMatch(/platform/);
    expect(validateReleaseForm(values({ releasedAt: "" })).releasedAt).toMatch(/release date/);
    expect(validateReleaseForm(values({ status: "testing", releasedAt: "" }))).toEqual({});
    expect(validateReleaseForm(values({ notes: "x".repeat(NOTES_MAX_LENGTH + 1) })).notes).toMatch(
      /at most/,
    );
    expect(
      validateReleaseForm(values({ status: "withdrawn", minSupported: true })).minSupported,
    ).toMatch(/Only a released/);
    const minimum = release({ min_supported: true });
    expect(
      validateReleaseForm({ ...formValues(minimum), status: "withdrawn" }, minimum).minSupported,
    ).toMatch(/^This is the minimum supported version/);
    expect(
      validateReleaseForm(values({ version: "1.1.1", minSupported: true }), release()).minSupported,
    ).toBe("Save the new version first, then mark it as the minimum");
    expect(validateReleaseForm(values({ minSupported: true }), release())).toEqual({});
  });

  test("create body: trimmed, platforms in order, no date — null", () => {
    expect(
      createRequest(
        values({
          version: " 1.2.0 ",
          build: " 46 ",
          platforms: ["ios", "android"],
          releasedAt: "",
        }),
      ),
    ).toEqual({
      version: "1.2.0",
      build: 46,
      platforms: ["android", "ios"],
      status: "released",
      released_at: null,
      notes: "Faster sync\n\n- Fixed photo upload",
    });
  });

  test("update body: only what changed", () => {
    const r = release();
    expect(updateRequest(r, values({ platforms: ["ios", "android"] }))).toBeUndefined();
    expect(
      updateRequest(
        r,
        values({
          build: "46",
          status: "withdrawn",
          notes: "",
          minSupported: true,
          version: "1.1.1",
        }),
      ),
    ).toEqual({ version: "1.1.1", build: 46, status: "withdrawn", notes: "", min_supported: true });
    expect(updateRequest(r, values({ platforms: ["android"], releasedAt: "2026-10-21" }))).toEqual({
      platforms: ["android"],
      released_at: "2026-10-21",
    });
  });

  test("confirmation only when the release becomes the minimum", () => {
    expect(minimumConfirmation(release(), values({ minSupported: true }))).toBe(3);
    expect(minimumConfirmation(release(), values())).toBeUndefined();
    const minimum = release({ min_supported: true });
    expect(minimumConfirmation(minimum, formValues(minimum))).toBeUndefined();
  });

  test("a refusal next to its field", () => {
    const refused = (status: number, message: string) =>
      releaseFormErrors(new ApiError(status, message));
    expect(refused(409, "body/version A release with this version already exists")).toEqual({
      version: "A release with this version already exists",
    });
    expect(refused(409, "body/build A release with this build already exists")).toEqual({
      build: "A release with this build already exists",
    });
    expect(refused(400, "body/released_at Required for a released version")).toEqual({
      releasedAt: "Required for a released version",
    });
    expect(refused(400, "body/status The minimum supported version stays released")).toEqual({
      minSupported: "The minimum supported version stays released",
    });
    expect(refused(403, "Platform admin only")).toEqual({ form: "Platform admin only" });
    expect(refused(400, "body/unknown Something")).toEqual({ form: "body/unknown Something" });
    expect(releaseFormErrors(new TypeError("fetch failed"))).toEqual({ form: CANNOT_REACH });
  });
});
