// S0-A3: contracts/openapi/*.yaml are exactly what the code generates; routes are split by surface.
import { readFile } from "node:fs/promises";
import { pino } from "pino";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import { buildApp } from "./app.ts";
import {
  generateOpenApi,
  offlineModules,
  renderOpenApi,
  SURFACES,
  type Surface,
} from "./openapi.ts";

const surfaces = Object.keys(SURFACES) as Surface[];

describe.each(surfaces)("contracts/openapi/%s.yaml", (surface) => {
  test("matches the code (run `pnpm --filter @sfa/api openapi` after changing a route)", async () => {
    const committed = await readFile(
      new URL(`../../../contracts/openapi/${surface}.yaml`, import.meta.url),
      "utf8",
    );
    expect(committed).toBe(await generateOpenApi(surface));
  });
});

test("each document holds only the routes of its surface", async () => {
  const docs: Record<string, string> = {};
  for (const surface of surfaces) {
    const app = await buildApp(
      { db: { ping: async () => {} }, logger: pino({ enabled: false }), ...offlineModules() },
      { openapi: surface },
    );
    const Item = z.object({ id: z.uuid(), name: z.string() });
    const Me = z.object({ id: z.uuid() }).meta({ id: "Me" });
    app.get(`${SURFACES.mobile.prefix}/me`, { schema: { response: { 200: Me } } }, () => ({
      id: "0a000000-0000-4000-8000-000000000001",
    }));
    app.get(`${SURFACES.mobile.prefix}/items`, { schema: { response: { 200: Item } } }, () => ({
      id: "0a000000-0000-4000-8000-000000000001",
      name: "x",
    }));
    app.post(
      `${SURFACES.admin.prefix}/items`,
      { schema: { body: Item.omit({ id: true }) } },
      () => ({}),
    );
    // Same prefix text, different surface: must not leak into the mobile document.
    app.get(`${SURFACES.mobile.prefix}-legacy/items`, () => ({}));
    docs[surface] = await renderOpenApi(app);
    await app.close();
  }

  expect(docs.mobile).toContain("/api/mobile/v1/items:");
  expect(docs.mobile).toMatch(/openapi: 3\.0\.3/);
  expect(docs.mobile).toContain("format: uuid");
  // A schema with an id is a component, and the reference to it resolves.
  expect(docs.mobile).toContain('$ref: "#/components/schemas/Me"');
  expect(docs.mobile).toMatch(/\ncomponents:\n {2}schemas:\n(?: {4}.*\n| {6}.*\n)* {4}Me:\n/);
  expect(docs.mobile).not.toContain("/api/admin/v1");
  expect(docs.mobile).not.toContain("legacy");
  expect(docs.mobile).not.toContain("/health");

  expect(docs.admin).toContain("/api/admin/v1/items:");
  expect(docs.admin).not.toContain("/api/mobile/v1");
  expect(docs.admin).not.toContain("/health");
});

test("a document keeps only the components its paths reference (the Zod registry is global)", async () => {
  const [mobile, admin] = await Promise.all([generateOpenApi("mobile"), generateOpenApi("admin")]);
  expect(mobile).toContain("MobileLoginResponse:");
  expect(mobile).not.toContain("AdminSession");
  expect(admin).toContain("AdminSession:");
  expect(admin).not.toContain("MobileLoginResponse");
  // Only the variant actually used is kept: request bodies as `…Input`, responses plain.
  expect(mobile).toContain("MobileLoginRequestInput:");
  expect(mobile).not.toMatch(/\n {4}MobileLoginRequest:\n/);
});

test("an optional body (`.optional()`, `.nullish()`) is `required: false` with a plain $ref (ADR-0020)", async () => {
  const app = await buildApp(
    { db: { ping: async () => {} }, logger: pino({ enabled: false }), ...offlineModules() },
    { openapi: "mobile" },
  );
  const Probe = z.object({ n: z.number() }).meta({ id: "OptionalProbe" });
  app.post(
    `${SURFACES.mobile.prefix}/optional`,
    { schema: { body: Probe.optional() } },
    () => ({}),
  );
  app.post(`${SURFACES.mobile.prefix}/nullish`, { schema: { body: Probe.nullish() } }, () => ({}));
  app.post(`${SURFACES.mobile.prefix}/required`, { schema: { body: Probe } }, () => ({}));
  const doc = await renderOpenApi(app);
  await app.close();
  const operation = (path: string) => doc.slice(doc.indexOf(`${path}:`)).split("\n  /")[0];
  for (const path of ["/api/mobile/v1/optional", "/api/mobile/v1/nullish"]) {
    const optional = operation(path);
    expect(optional).toContain("required: false");
    expect(optional).toContain('$ref: "#/components/schemas/OptionalProbeInput"');
    expect(optional).not.toMatch(/allOf|nullable|x-optional-body/);
  }
  expect(operation("/api/mobile/v1/required")).toContain("required: true");
});
