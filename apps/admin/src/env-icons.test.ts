// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { envIcons, STAGING_ICONS, stagingIcons } from "../env-icons.ts";

const indexHtml = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const publicFile = (path: string) => new URL(`../public${path}`, import.meta.url);

function transform(environment: string | undefined) {
  const hook = envIcons(environment).transformIndexHtml;
  if (typeof hook !== "function") throw new Error("expected a transformIndexHtml function");
  return hook.call(undefined as never, indexHtml, undefined as never);
}

describe("envIcons", () => {
  it("swaps the favicon and the touch icon of a staging build", () => {
    const html = transform("staging") as string;
    expect(html).toContain('<link rel="icon" href="/favicon-staging.svg" type="image/svg+xml" />');
    expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon-staging.png" />');
    expect(html).not.toContain('href="/favicon.svg"');
  });

  it.each(["production", undefined])("keeps the production icons for %s", (environment) => {
    expect(transform(environment)).toBe(indexHtml);
  });

  it("fails when index.html lost an icon", () => {
    expect(() => stagingIcons("<head></head>")).toThrow('index.html has no href="/favicon.svg"');
  });

  it("has every staging icon in public/", () => {
    for (const staging of Object.values(STAGING_ICONS)) {
      expect(readFileSync(publicFile(staging)).length).toBeGreaterThan(0);
    }
  });
});
