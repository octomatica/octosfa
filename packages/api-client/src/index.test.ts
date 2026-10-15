import { expect, test } from "vitest";
import { createAdminClient } from "./index";

test("admin client sends requests to the base URL with the given fetch", async () => {
  const seen: string[] = [];
  const client = createAdminClient({
    baseUrl: "https://admin.example/",
    fetch: async (request: Request) => {
      seen.push(`${request.method} ${request.url}`);
      return Response.json({ ok: true });
    },
  });
  // No admin routes exist yet (task 0.6): call an untyped path through the generic signature.
  const untyped = client as unknown as {
    GET(path: string): Promise<{ data?: unknown; response: Response }>;
  };
  const { data, response } = await untyped.GET("/api/admin/v1/ping");

  expect(response.status).toBe(200);
  expect(data).toEqual({ ok: true });
  expect(seen).toEqual(["GET https://admin.example/api/admin/v1/ping"]);
});
