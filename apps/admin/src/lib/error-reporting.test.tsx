// Task 0.11: S0-E1 (admin errors reach Sentry with environment, release, tenant and project) and
// S0-E2 (no passwords, tokens, Authorization, emails or names in an event).
import * as Sentry from "@sentry/react";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { App } from "@/app";
import { createAppRouter } from "@/router";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  platformAdmin,
  projectAdmin,
  sessionBody,
  user,
} from "@/testing/fake-api";
import {
  contextTags,
  FILTERED,
  initErrorReporting,
  scrubBreadcrumb,
  scrubEvent,
  scrubText,
} from "./error-reporting";

describe("scrubEvent", () => {
  test("keeps only the user id, the User-Agent and the path of the page", () => {
    const event = scrubEvent({
      user: { id: "u1", email: "anna@example.test", username: "Anna Field" },
      request: {
        url: "https://staging.sfa.octomatica.io/tenants/t1?q=anna@example.test#x",
        headers: { "User-Agent": "Chrome", Referer: "https://x.test/?token=t" },
        cookies: { a: "b" },
      },
    });
    expect(event.user).toEqual({ id: "u1" });
    expect(event.request).toEqual({
      url: "https://staging.sfa.octomatica.io/tenants/t1",
      headers: { "User-Agent": "Chrome" },
    });
    expect(scrubEvent({ request: {} }).request).toEqual({});
  });

  test("emails and tokens in messages, extra and contexts are filtered", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSJ9.c2lnbmF0dXJl";
    const event = scrubEvent({
      message: "no access for pa@example.test",
      exception: { values: [{ value: `Bearer ${jwt}` }, { type: "TypeError" }] },
      extra: { accessToken: jwt, user: { email: "pa@example.test", id: "u1" } },
      contexts: { browser: { name: "Chrome" } },
      user: { username: "x" },
    });
    expect(event.message).toBe(`no access for ${FILTERED}`);
    expect(event.exception?.values?.[0]?.value).toBe(FILTERED);
    expect(event.extra).toEqual({ accessToken: FILTERED, user: { email: FILTERED, id: "u1" } });
    expect(event.contexts).toEqual({ browser: { name: "Chrome" } });
    expect(event.user).toEqual({});
  });

  test("breadcrumbs: emails in messages, query strings of URLs, secret keys", () => {
    expect(
      scrubBreadcrumb({
        message: "signed in as pa@example.test",
        data: {
          url: "https://api.x.test/a?token=t",
          from: "/login?next=a",
          to: "/tenants",
          password: "pw",
        },
      }),
    ).toEqual({
      message: `signed in as ${FILTERED}`,
      data: { url: "https://api.x.test/a", from: "/login", to: "/tenants", password: FILTERED },
    });
    expect(scrubBreadcrumb({ category: "ui.click" })).toEqual({ category: "ui.click" });
  });
});

describe("#38: names, tags and refresh tokens", () => {
  test("a person's name under `name` is filtered; the browser and the OS keep theirs", () => {
    const event = scrubEvent({
      extra: { member: { id: "u1", name: "Anna Field", display_name: "Anna" }, name: "Anna" },
      contexts: {
        browser: { name: "Chrome", version: "141" },
        os: { name: "macOS" },
        user: { name: "Anna Field" },
      },
      tags: { tenant: "t1", note: "for pa@example.test", name: "Anna" },
    });
    expect(event.extra).toEqual({
      member: { id: "u1", name: FILTERED, display_name: FILTERED },
      name: FILTERED,
    });
    expect(event.contexts).toEqual({
      browser: { name: "Chrome", version: "141" },
      os: { name: "macOS" },
      user: { name: FILTERED },
    });
    expect(event.tags).toEqual({ tenant: "t1", note: `for ${FILTERED}`, name: FILTERED });
  });

  test("a refresh token (43 base64url characters) is cut out of text; a UUID stays", () => {
    const token = `${"Ab1_-".repeat(8)}Ab1`;
    expect(token).toHaveLength(43);
    expect(scrubText(`refresh ${token} failed`)).toBe(`refresh ${FILTERED} failed`);
    const constraint = 'constraint "project_membership_project_user_role_unique"';
    expect(scrubText(constraint)).toBe(constraint);
    const id = "0b9f3c1e-7d2a-4c55-9e0b-3f1a2b4c5d6e";
    expect(scrubText(`no project ${id}`)).toBe(`no project ${id}`);
  });
});

describe("contextTags", () => {
  test("route parameters first, then the only project of the user", () => {
    expect(contextTags(undefined, {})).toEqual({});
    expect(contextTags(platformAdmin(), { tenantId: "t9" })).toEqual({ tenant: "t9" });
    expect(contextTags(projectAdmin(), {})).toEqual({ tenant: IDS.tenant, project: IDS.project });
    // The user's only project is in another client than the screen: not this screen's project.
    expect(contextTags(projectAdmin(), { tenantId: "t9" })).toEqual({ tenant: "t9" });
    expect(contextTags(projectAdmin(), { projectId: "p9" })).toEqual({
      tenant: IDS.tenant,
      project: "p9",
    });
  });

  test("two projects: no project tag", () => {
    const u = user({
      memberships: [
        { tenant_id: IDS.tenant, project_id: IDS.project, role: "observer" },
        { tenant_id: IDS.tenant, project_id: IDS.otherProject, role: "observer" },
      ],
    });
    expect(contextTags(u, {})).toEqual({});
  });
});

test("without a DSN reporting stays off", () => {
  expect(initErrorReporting(undefined)).toBe(false);
});

describe("Sentry with a test transport", () => {
  const events: Sentry.Event[] = [];

  beforeAll(() => {
    expect(
      initErrorReporting({
        dsn: "https://public@sentry.example.test/1",
        environment: "staging",
        release: "0123abc",
        transport: (options) =>
          Sentry.createTransport(options, async (request) => {
            const body =
              typeof request.body === "string"
                ? request.body
                : new TextDecoder().decode(request.body);
            const lines = body.split("\n").filter(Boolean);
            for (let i = 1; i + 1 < lines.length; i += 2) {
              const header = JSON.parse(lines[i] as string) as { type: string };
              if (header.type === "event") events.push(JSON.parse(lines[i + 1] as string));
            }
            return { statusCode: 200 };
          }),
      }),
    ).toBe(true);
  });
  beforeEach(() => {
    events.length = 0;
  });
  afterAll(async () => {
    await Sentry.close(1_000);
  });

  async function reported(): Promise<Sentry.Event> {
    await Sentry.flush(2_000);
    expect(events).toHaveLength(1);
    return events[0] as Sentry.Event;
  }

  test("S0-E1: an error on a client's screen has environment, release, user id and the client", async () => {
    const body = sessionBody(platformAdmin(), "access-secret-1");
    const fake = new FakeServer()
      .on("POST /api/admin/v1/auth/login", () => json(200, body))
      .on(`GET /api/admin/v1/tenants/${IDS.tenant}/projects`, () => json(200, []))
      .on("GET /api/admin/v1/tenants", () => json(200, []));
    const api = fakeApi(fake);
    await api.signIn(body.user.email, "pw");
    const history = createMemoryHistory({ initialEntries: [`/tenants/${IDS.tenant}`] });
    render(<App api={api} queryClient={new QueryClient()} history={history} />);
    expect(await screen.findByRole("button", { name: "Create project" })).toBeTruthy();

    Sentry.captureException(new Error(`render failed for ${body.user.email}`));
    const event = await reported();
    expect(event.environment).toBe("staging");
    expect(event.release).toBe("0123abc");
    expect(event.tags).toMatchObject({ tenant: IDS.tenant });
    expect(event.tags).not.toHaveProperty("project");
    expect(event.user).toEqual({ id: IDS.user });
    // S0-E2: neither the access token nor the email.
    const text = JSON.stringify(event);
    expect(text).not.toContain("access-secret-1");
    expect(text).not.toContain(body.user.email);
    expect(text).not.toContain(body.user.name);
  });

  test("a screen that fails to render is reported by the router", async () => {
    const router = createAppRouter({
      api: fakeApi(new FakeServer()),
      queryClient: new QueryClient(),
    });
    router.options.defaultOnCatch?.(new Error("boom"), { componentStack: "" });
    const event = await reported();
    expect(event.exception?.values?.[0]?.value).toBe("boom");
  });
});
