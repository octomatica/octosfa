// «Ask assistant» of the top bar (#144, task A.3, ADR-0122, scenarios A-1, A-3, A-4, A-5, A-6): the
// button only when the assistant is on, the panel with the suggestions of the screen, the answer as
// it streams with its links and screen buttons, the conversation across screens, the limit, the
// failure, the rating and «New conversation», on a fake API.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test } from "vitest";
import { App } from "@/app";
import { setLanguagePreference } from "@/i18n/locale";
import type { AssistantEvent } from "@/lib/assistant";
import type { SessionUser } from "@/lib/session";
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

const API = "/api/admin/v1";
const PROJECT = {
  id: IDS.project,
  tenant_id: IDS.tenant,
  name: "Demo Merch",
  status: "draft",
  timezone: "Europe/Warsaw",
  language: "en",
  photo_retention_months: 12,
  created_at: "2026-10-15T08:00:00.000Z",
};
const TENANT = { id: IDS.tenant, name: "Demo", status: "active", created_at: PROJECT.created_at };

const sse = (...events: AssistantEvent[]) =>
  new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  });

const OUTLETS_ANSWER: AssistantEvent[] = [
  { type: "delta", text: "1. Open [Outlets](help:project-admin/outlets).\n" },
  { type: "delta", text: "2. Select **Import** and see [this](https://evil.example)." },
  {
    type: "done",
    articles: [{ id: "project-admin/outlets", title: "Outlets" }],
    screens: [{ path: `/projects/${IDS.project}/outlets`, title: "Outlets" }],
    truncated: false,
  },
];

interface Setup {
  enabled?: boolean;
  answer?: (request: Request) => Response | Promise<Response>;
}

async function open(path: string, who: SessionUser, setup: Setup = {}) {
  const fake = new FakeServer()
    .on(`GET ${API}/tenants`, () => json(200, [TENANT]))
    .on(`GET ${API}/tenants/${IDS.tenant}/projects`, () => json(200, [PROJECT]))
    .on(`GET ${API}/projects/${IDS.project}`, () => json(200, PROJECT))
    .on(`GET ${API}/projects/${IDS.project}/outlets`, () => json(200, { total: 0, outlets: [] }))
    .on(`GET ${API}/projects/${IDS.project}/field-workers`, () => json(200, []))
    .on(`GET ${API}/assistant`, (request) => {
      const route = new URL(request.url).searchParams.get("route");
      return json(200, {
        enabled: setup.enabled ?? true,
        suggestions: route === "/projects/$projectId/outlets" ? ["Import outlets from a file"] : [],
      });
    })
    .on(`POST ${API}/assistant/answer`, setup.answer ?? (() => sse(...OUTLETS_ANSWER)))
    .on(`POST ${API}/assistant/feedback`, () => new Response(null, { status: 204 }));
  const body = sessionBody(who);
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({ initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return { history, fake };
}

const panel = () => screen.getByRole("complementary", { name: "Assistant" });
const openPanel = async () => {
  await userEvent.click(await screen.findByRole("button", { name: "Ask assistant" }));
  return within(await screen.findByRole("complementary", { name: "Assistant" }));
};
const askIn = async (p: ReturnType<typeof within>, question: string) => {
  await userEvent.type(p.getByRole("textbox", { name: "Your question" }), question);
  await userEvent.click(p.getByRole("button", { name: "Send" }));
};

afterEach(() => {
  act(() => setLanguagePreference("system"));
});

describe("«Ask assistant»", () => {
  test("A-6: no button when the assistant is off", async () => {
    await open("/tenants", platformAdmin(), { enabled: false });
    expect(await screen.findByRole("button", { name: "Help for this screen" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ask assistant" })).toBeNull();
  });

  test("A-1: a suggestion of the screen, the answer with its article and the screen button", async () => {
    const { history, fake } = await open(`/projects/${IDS.project}/outlets`, projectAdmin());
    const p = await openPanel();
    expect(
      p.getByText("Do not paste personal data. AI answers can be wrong: check them in Help."),
    ).toBeTruthy();
    await userEvent.click(p.getByRole("button", { name: "Import outlets from a file" }));

    const conversation = within(await p.findByRole("list", { name: "Conversation" }));
    expect(conversation.getByText("Import outlets from a file")).toBeTruthy();
    await conversation.findByRole("navigation", { name: "Help articles" });
    // The link of the answer opens the article; any other address stays text.
    const inline = conversation.getAllByRole("link", { name: "Outlets" });
    expect(inline.map((a) => a.getAttribute("href"))).toEqual([
      "/help?article=project-admin%2Foutlets",
      "/help?article=project-admin%2Foutlets",
    ]);
    expect(conversation.getByText("this")).toBeTruthy();
    expect(conversation.queryByRole("link", { name: "this" })).toBeNull();
    expect(conversation.getByText("Import").tagName).toBe("STRONG");

    const request = fake.requests.find((r) => r.url.endsWith("/assistant/answer"));
    expect(await request?.json()).toEqual({
      question: "Import outlets from a file",
      history: [],
      project_id: IDS.project,
      route: "/projects/$projectId/outlets",
    });

    await userEvent.click(conversation.getByRole("button", { name: "Open Outlets" }));
    await waitFor(() => expect(history.location.pathname).toBe(`/projects/${IDS.project}/outlets`));
  });

  test("A-3: going to another screen keeps the panel and the conversation; the history goes along", async () => {
    const { history, fake } = await open("/tenants", platformAdmin());
    const p = await openPanel();
    await askIn(p, "How do I add a client?");
    await p.findByRole("button", { name: "Helpful" });

    await userEvent.click(screen.getByRole("link", { name: "Demo" }));
    await waitFor(() => expect(history.location.pathname).toBe(`/tenants/${IDS.tenant}`));
    expect(within(panel()).getByText("How do I add a client?")).toBeTruthy();

    await askIn(within(panel()), "And a project?");
    await waitFor(() =>
      expect(within(panel()).getAllByRole("button", { name: "Helpful" })).toHaveLength(2),
    );
    const asked = fake.requests.filter((r) => r.url.endsWith("/assistant/answer"));
    const second = await asked[1]?.json();
    expect(second.route).toBe("/tenants/$tenantId");
    expect(second.history.map((t: { role: string }) => t.role)).toEqual(["user", "assistant"]);

    // Closed and opened again: the conversation is still there until «New conversation».
    await userEvent.click(within(panel()).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("complementary", { name: "Assistant" })).toBeNull();
    const again = await openPanel();
    expect(again.getByText("And a project?")).toBeTruthy();
    await userEvent.click(again.getByRole("button", { name: "New conversation" }));
    expect(again.queryByRole("list", { name: "Conversation" })).toBeNull();
    expect(again.getByText("I answer questions about the admin from the Help.")).toBeTruthy();

    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("complementary", { name: "Assistant" })).toBeNull();
  });

  test("A-5: the limit of the day, with the search of the help", async () => {
    await open("/tenants", platformAdmin(), {
      answer: () =>
        json(429, {
          statusCode: 429,
          error: "Too Many Requests",
          message: "limit",
          code: "assistant_limit",
          scope: "user",
        }),
    });
    const p = await openPanel();
    await askIn(p, "How do I add a client?");
    expect((await p.findByRole("alert")).textContent).toBe(
      "The limit of questions for today is used up. The answer may be in Help.",
    );
    await userEvent.type(p.getByRole("searchbox", { name: "Search help" }), "client");
    const results = within(p.getByRole("list", { name: "Search results" }));
    expect(results.getByRole("link", { name: "Clients and projects" })).toBeTruthy();
  });

  test("an answer cannot carry HTML, pictures or other links", async () => {
    await open("/tenants", platformAdmin(), {
      answer: () =>
        sse(
          {
            type: "delta",
            text: '<img src=x onerror="alert(1)"> ![pic](help:faq) <https://evil.example> [x](javascript:alert(1)) [FAQ](help:faq)',
          },
          { type: "done", articles: [], screens: [], truncated: false },
        ),
    });
    const p = await openPanel();
    await askIn(p, "Q");
    const conversation = await p.findByRole("list", { name: "Conversation" });
    await within(conversation).findByRole("button", { name: "Helpful" });
    expect(conversation.querySelector("img")).toBeNull();
    expect(
      within(conversation)
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    ).toEqual(["/help?article=faq"]);
    expect(within(conversation).getByText(/onerror/)).toBeTruthy();
  });

  test("the limit of the company this month", async () => {
    await open("/tenants", platformAdmin(), {
      answer: () =>
        json(429, {
          statusCode: 429,
          error: "Too Many Requests",
          message: "limit",
          code: "assistant_limit",
          scope: "client",
        }),
    });
    const p = await openPanel();
    await askIn(p, "Q");
    expect((await p.findByRole("alert")).textContent).toBe(
      "The limit of questions of your company for this month is used up. The answer may be in Help.",
    );
  });

  test("A-6: the provider fails after some text: the text stays, «unavailable»", async () => {
    await open("/tenants", platformAdmin(), {
      answer: () =>
        sse({ type: "delta", text: "Partial answer" }, { type: "error", code: "unavailable" }),
    });
    const p = await openPanel();
    await askIn(p, "Q");
    expect((await p.findByRole("alert")).textContent).toBe(
      "The assistant is unavailable right now. Try searching Help.",
    );
    expect(p.getByText("Partial answer")).toBeTruthy();
    expect(p.queryByRole("button", { name: "Helpful" })).toBeNull();
  });

  test("a long answer asks to narrow the question; 👎 once", async () => {
    const { fake } = await open("/tenants", platformAdmin(), {
      answer: () =>
        sse(
          { type: "delta", text: "Long" },
          { type: "done", articles: [], screens: [], truncated: true },
        ),
    });
    const p = await openPanel();
    await askIn(p, "Q");
    expect(await p.findByText("The answer came out long: narrow the question.")).toBeTruthy();
    await userEvent.click(p.getByRole("button", { name: "Not helpful" }));
    expect(await p.findByText("Thanks for the rating")).toBeTruthy();
    const rated = fake.requests.filter((r) => r.url.endsWith("/assistant/feedback"));
    expect(rated).toHaveLength(1);
    expect(await rated[0]?.json()).toEqual({ rating: "down", articles: [] });
  });

  test("«Stop» while the answer is written", async () => {
    await open("/tenants", platformAdmin(), {
      answer: (request) =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(
                new TextEncoder().encode(
                  `data: ${JSON.stringify({ type: "delta", text: "Writing" })}\n\n`,
                ),
              );
              request.signal.addEventListener("abort", () =>
                controller.error(new DOMException("aborted", "AbortError")),
              );
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        ),
    });
    const p = await openPanel();
    await askIn(p, "Q");
    expect(await p.findByText("Writing…")).toBeTruthy();
    await userEvent.click(p.getByRole("button", { name: "Stop" }));
    expect(await p.findByText("The answer was stopped.")).toBeTruthy();
    expect(p.getByRole("button", { name: "Send" })).toBeTruthy();
  });

  test("A-4: Russian texts for the observer", async () => {
    act(() => setLanguagePreference("ru"));
    await open(
      "/projects",
      user({
        email: "client@example.test",
        memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "observer" }],
      }),
    );
    await userEvent.click(await screen.findByRole("button", { name: "Спросить помощника" }));
    const p = within(await screen.findByRole("complementary", { name: "Помощник" }));
    expect(p.getByRole("textbox", { name: "Ваш вопрос" })).toBeTruthy();
    expect(
      p.getByText(
        "Не вставляйте персональные данные. Ответы ИИ могут ошибаться: проверяйте по Справке.",
      ),
    ).toBeTruthy();
  });
});
