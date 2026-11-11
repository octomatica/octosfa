// Task 0.11: S0-E1 (server errors reach Sentry with environment, release, tenant and project) and
// S0-E2 (no passwords, tokens, Authorization, emails or names in an event).
import * as Sentry from "@sentry/node";
import type { FastifyRequest } from "fastify";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  ADMIN_PROJECT_FAIL,
  DEVICE,
  type Harness,
  harness,
  IDS,
  MOBILE_FAIL,
  PASSWORD,
  USERS,
} from "../test/auth-fixture.ts";
import { SURFACES } from "./app.ts";
import {
  createErrorReporter,
  FILTERED,
  requestTags,
  scrubBreadcrumb,
  scrubEvent,
  scrubText,
} from "./errors.ts";
import { newRefreshToken, refreshTokenHash } from "./modules/auth/tokens.ts";

/** Events of the envelopes the SDK would have sent (envelope: header line, then item pairs). */
function testTransport(events: Sentry.Event[]): Sentry.NodeOptions["transport"] {
  return (options) =>
    Sentry.createTransport(options, async (request) => {
      const body =
        typeof request.body === "string" ? request.body : new TextDecoder().decode(request.body);
      const lines = body.split("\n").filter(Boolean);
      for (let i = 1; i + 1 < lines.length; i += 2) {
        const header = JSON.parse(lines[i] as string) as { type: string };
        if (header.type === "event") events.push(JSON.parse(lines[i + 1] as string));
      }
      return { statusCode: 200 };
    });
}

function fakeRequest(params: Record<string, string>): FastifyRequest {
  return { params } as unknown as FastifyRequest;
}

describe("scrubEvent", () => {
  test("keeps only the user id, safe headers and the path of the URL", () => {
    const event = scrubEvent({
      user: { id: "u1", email: "anna@example.test", username: "Anna Field", ip_address: "1.2.3.4" },
      request: {
        method: "POST",
        url: "https://api.example.test/api/mobile/v1/auth/login?email=anna@example.test",
        headers: {
          Authorization: "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSJ9.c2ln",
          Cookie: "refresh=secret",
          "User-Agent": "okhttp",
          "x-request-id": "r1",
        },
        cookies: { refresh: "secret" },
        data: { email: "anna@example.test", password: "pw" },
        query_string: "email=anna@example.test",
      },
    });
    expect(event.user).toEqual({ id: "u1" });
    expect(event.request).toEqual({
      method: "POST",
      url: "https://api.example.test/api/mobile/v1/auth/login",
      headers: { "User-Agent": "okhttp", "x-request-id": "r1" },
    });
  });

  test("emails and tokens in messages, extra and contexts are filtered; stack variables dropped", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSJ9.c2lnbmF0dXJl";
    const event = scrubEvent({
      message: "failed for anna@example.test",
      exception: {
        values: [
          {
            type: "Error",
            value: `token ${jwt} of Anna.Field@example.test, auth Bearer abc.def`,
            stacktrace: { frames: [{ function: "f", vars: { password: "pw" } }] },
          },
        ],
      },
      extra: {
        refreshToken: "r",
        nested: { new_password: "p", note: "mail anna@example.test", full_name: "Anna Field" },
        list: [{ authorization: "x" }],
        body: { key: "ab".repeat(32), key_count: 2 },
      },
      contexts: { os: { name: "Linux" }, auth: { session_id: "s" } },
    });
    expect(event.message).toBe(`failed for ${FILTERED}`);
    const exception = event.exception?.values?.[0];
    expect(exception?.value).toBe(`token ${FILTERED} of ${FILTERED}, auth ${FILTERED}`);
    expect(exception?.stacktrace?.frames?.[0]).toEqual({ function: "f" });
    expect(event.extra).toEqual({
      refreshToken: FILTERED,
      nested: { new_password: FILTERED, note: `mail ${FILTERED}`, full_name: FILTERED },
      list: [{ authorization: FILTERED }],
      body: { key: FILTERED, key_count: 2 },
    });
    expect(event.contexts).toEqual({ os: { name: "Linux" }, auth: { session_id: FILTERED } });
  });

  test("an event without a user id loses the whole user; breadcrumbs are scrubbed", () => {
    const event = scrubEvent({
      user: { email: "anna@example.test" },
      breadcrumbs: [
        {
          message: "sent to anna@example.test",
          data: { url: "https://x.test/a?token=t", password: "pw" },
        },
      ],
    });
    expect(event.user).toEqual({});
    expect(event.breadcrumbs).toEqual([
      { message: `sent to ${FILTERED}`, data: { url: "https://x.test/a", password: FILTERED } },
    ]);
    expect(scrubBreadcrumb({ category: "http" })).toEqual({ category: "http" });
  });
});

describe("#38: names, tags, refresh tokens and query parameters", () => {
  test("a person's name under `name` is filtered at any depth; os, browser, runtime keep theirs", () => {
    const event = scrubEvent({
      extra: {
        name: "Anna Field",
        user: { id: "u1", name: "Anna Field" },
        members: [{ name: "Ivan Petrov", role: "field_worker" }],
        job: { name: "plan.expand" },
        staff: { displayName: "Anna", surname: "Field", middle_name: "M", patronymic: "P" },
      },
      contexts: {
        os: { name: "Linux", version: "6" },
        browser: { name: "Chrome" },
        runtime: { name: "node", version: "v24" },
        gpu: { name: "none" },
        member: { name: "Anna Field" },
      },
      tags: { tenant: "t1", note: "for anna@example.test", user_name: "Anna", name: "Anna" },
    });
    expect(event.extra).toEqual({
      name: FILTERED,
      user: { id: "u1", name: FILTERED },
      members: [{ name: FILTERED, role: "field_worker" }],
      job: { name: FILTERED },
      staff: {
        displayName: FILTERED,
        surname: FILTERED,
        middle_name: FILTERED,
        patronymic: FILTERED,
      },
    });
    expect(event.contexts).toEqual({
      os: { name: "Linux", version: "6" },
      browser: { name: "Chrome" },
      runtime: { name: "node", version: "v24" },
      gpu: { name: "none" },
      member: { name: FILTERED },
    });
    expect(event.tags).toEqual({
      tenant: "t1",
      note: `for ${FILTERED}`,
      user_name: FILTERED,
      name: FILTERED,
    });
  });

  test("a refresh token and its hash are cut out of free text; UUIDs and words stay", () => {
    const token = newRefreshToken();
    const hash = refreshTokenHash(token);
    expect(scrubText(`refresh ${token} failed`)).toBe(`refresh ${FILTERED} failed`);
    expect(scrubText(`"${hash}"`)).toBe(`"${FILTERED}"`);
    expect(scrubText(`token=${token}&x=1`)).toBe(`token=${FILTERED}&x=1`);
    // A constraint name of exactly 43 characters is what a 5xx needs to be understood.
    const unique = 'violates unique constraint "project_membership_project_user_role_unique"';
    expect(scrubText(unique)).toBe(unique);
    const id = "0b9f3c1e-7d2a-4c55-9e0b-3f1a2b4c5d6e";
    expect(scrubText(`no session ${id} (${"a".repeat(42)}, ${"b".repeat(44)})`)).toBe(
      `no session ${id} (${"a".repeat(42)}, ${"b".repeat(44)})`,
    );
  });

  test("the API key of a project is cut out of free text (ADR-0133 п. 1)", () => {
    const key = `sfa_${"Ab-_9".repeat(8)}xyz`;
    expect(key).toHaveLength(47);
    expect(scrubText(`key ${key} refused`)).toBe(`key ${FILTERED} refused`);
    expect(scrubText(`Authorization: Bearer ${key}`)).not.toContain(key);
  });

  test("the webhook secret of a project is cut out of free text (ADR-0134 п. 2)", () => {
    const secret = `whsec_${"Ab-_9".repeat(8)}xyz`;
    expect(secret).toHaveLength(49);
    expect(scrubText(`secret ${secret} refused`)).toBe(`secret ${FILTERED} refused`);
  });

  test("the parameters of a failed Drizzle query are cut, the query stays", () => {
    const message =
      'Failed query: insert into "users" ("email", "name", "password_hash") values ($1, $2, $3)\n' +
      "params: anna@example.test,Anna Field,$argon2id$v=19$m=19456,t=2,p=1$abc$def\nsecond line";
    expect(scrubText(message)).toBe(
      'Failed query: insert into "users" ("email", "name", "password_hash") values ($1, $2, $3)\n' +
        `params: ${FILTERED}`,
    );
    expect(scrubText("params: are fine on the first line")).toBe(
      "params: are fine on the first line",
    );
  });
});

describe("requestTags", () => {
  test("route parameters, without a signed-in user", () => {
    expect(requestTags(fakeRequest({ tenantId: "t1", projectId: "p1" }))).toEqual({
      tenant: "t1",
      project: "p1",
    });
    expect(requestTags(fakeRequest({}))).toEqual({});
  });
});

describe("API with a test transport", () => {
  const events: Sentry.Event[] = [];
  let h: Harness;
  let errors: ReturnType<typeof createErrorReporter>;

  beforeAll(async () => {
    errors = createErrorReporter({
      dsn: "https://public@sentry.example.test/1",
      environment: "staging",
      release: "0123abc",
      transport: testTransport(events),
      processHandlers: false,
    });
    h = await harness(undefined, { errors });
  });
  afterAll(async () => {
    await h?.close();
    await Sentry.close(1_000);
  });

  async function failWith(url: string, app: "mobile" | "admin", email: string) {
    const login = await h.app.inject({
      method: "POST",
      url: `${SURFACES[app].prefix}/auth/login`,
      payload: { email, password: PASSWORD, ...(app === "mobile" ? { device: DEVICE } : {}) },
    });
    expect(login.statusCode).toBe(200);
    const token = login.json().access_token as string;
    events.length = 0;
    const res = await h.app.inject({
      method: "GET",
      url,
      headers: { authorization: `Bearer ${token}`, cookie: "sfa_refresh=secret-cookie" },
    });
    expect(res.statusCode).toBe(500);
    await Sentry.flush(2_000);
    expect(events).toHaveLength(1);
    return { event: events[0] as Sentry.Event, token, requestId: res.headers["x-request-id"] };
  }

  test("S0-E1: a mobile server error has environment, release, tenant and project of the user", async () => {
    const { event, token, requestId } = await failWith(
      MOBILE_FAIL,
      "mobile",
      USERS.fieldWorker.email,
    );
    expect(event.environment).toBe("staging");
    expect(event.release).toBe("0123abc");
    expect(event.tags).toMatchObject({
      tenant: IDS.tenant,
      project: IDS.project,
      request_id: requestId,
      method: "GET",
      route: MOBILE_FAIL,
    });
    expect(event.user).toEqual({ id: USERS.fieldWorker.id });

    // S0-E2: nothing of the request's credentials or the user's email in the whole event.
    const text = JSON.stringify(event);
    expect(text).not.toContain(token);
    expect(text).not.toContain("secret-cookie");
    expect(text.toLowerCase()).not.toContain("authorization");
    expect(text.toLowerCase()).not.toContain(USERS.fieldWorker.email.toLowerCase());
    expect(text).not.toContain(PASSWORD);
    expect(event.exception?.values?.[0]?.value).toBe(
      `lookup failed for ${USERS.fieldWorker.id}: ${FILTERED}`,
    );
  });

  test("S0-E1: an admin error on a project route is tagged with that project and its tenant", async () => {
    const url = ADMIN_PROJECT_FAIL.replace(":projectId", IDS.project);
    const { event, token } = await failWith(url, "admin", USERS.projectAdmin.email);
    expect(event.tags).toMatchObject({ tenant: IDS.tenant, project: IDS.project });
    expect(JSON.stringify(event)).not.toContain(token);
  });

  test("a Platform admin without memberships: no tenant or project tag", async () => {
    const url = ADMIN_PROJECT_FAIL.replace(":projectId", IDS.otherProject);
    const { event } = await failWith(url, "admin", USERS.platformAdmin.email);
    expect(event.tags).toMatchObject({ project: IDS.otherProject });
    expect(event.tags).not.toHaveProperty("tenant");
  });

  test("a failure of background work is tagged with the job, tenant and project, and scrubbed", async () => {
    events.length = 0;
    errors.captureJobError(new Error(`expansion failed for ${USERS.fieldWorker.email}`), {
      job: "plan.expand",
      tenant: IDS.tenant,
      project: IDS.project,
    });
    await Sentry.flush(2_000);
    expect(events).toHaveLength(1);
    expect(events[0]?.tags).toMatchObject({
      job: "plan.expand",
      tenant: IDS.tenant,
      project: IDS.project,
    });
    expect(events[0]?.exception?.values?.[0]?.value).toBe(`expansion failed for ${FILTERED}`);
  });

  test("#38: a name in a context, a refresh token and query parameters do not reach Sentry", async () => {
    events.length = 0;
    // Built, not written: the SDK sends the source lines around a frame of this file.
    const person = ["Anna", "Field"].join(" ");
    const token = newRefreshToken();
    Sentry.setContext("member", { id: "u1", name: person });
    try {
      const err = new Error(`Failed query: select 1 where token = $1\nparams: ${token},${person}`);
      err.cause = new Error(`refresh ${token} is unknown`);
      errors.captureJobError(err, { job: "auth.refresh" });
      await Sentry.flush(2_000);
    } finally {
      Sentry.setContext("member", null);
    }
    expect(events).toHaveLength(1);
    const event = events[0] as Sentry.Event;
    const text = JSON.stringify(event);
    expect(text).not.toContain(person);
    expect(text).not.toContain(token);
    expect(event.contexts?.member).toEqual({ id: "u1", name: FILTERED });
    expect(event.contexts?.runtime?.name).toBe("node");
    expect(event.contexts?.os?.name).toEqual(expect.any(String));
  });

  test("client errors (4xx) are not reported", async () => {
    events.length = 0;
    const res = await h.app.inject({ method: "GET", url: MOBILE_FAIL });
    expect(res.statusCode).toBe(401);
    await Sentry.flush(1_000);
    expect(events).toHaveLength(0);
  });
});
