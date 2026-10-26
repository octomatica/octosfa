// What OctoSFA can do (issue 398, ADR-0125): the start page of a guest, the same page for the
// signed in at `/features`, the language switch of the page and the motion that respects the OS.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "@/app";
import { LANGUAGE_KEY, setLanguagePreference } from "@/i18n/locale";
import type { Api } from "@/lib/api";
import { FakeServer, fakeApi, json, projectAdmin, sessionBody } from "@/testing/fake-api";

function open(path: string, api: Api) {
  const history = createMemoryHistory({ initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

async function signedIn() {
  const body = sessionBody(projectAdmin());
  const fake = new FakeServer()
    .on("POST /api/admin/v1/auth/login", () => json(200, body))
    .on("GET /api/admin/v1/projects", () => json(200, []))
    .on("POST /api/admin/v1/auth/logout", () => new Response(null, { status: 204 }));
  const api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  return api;
}

beforeEach(() => {
  localStorage.clear();
  act(() => setLanguagePreference("en"));
});
afterEach(() => act(() => setLanguagePreference("system")));

describe("showcase", () => {
  test("a guest at the start page sees the showcase and signs in from it", async () => {
    const history = open("/", fakeApi(new FakeServer()));
    expect(
      await screen.findByRole("heading", { level: 1, name: /Field merchandising/ }),
    ).toBeTruthy();
    expect(history.location.pathname).toBe("/");
    expect(document.title).toBe("OctoSFA: field merchandising that works offline");

    const features = screen.getByRole("heading", { name: /Everything a field team needs/ })
      .parentElement?.parentElement as HTMLElement;
    for (const name of ["Offline the whole working day", "Visit builder", "Supervisor tasks"])
      expect(within(features).getByRole("heading", { name })).toBeTruthy();
    // Shelf recognition is not built yet (RFC-6): the card says so.
    expect(
      within(features).getByRole("heading", { name: "Shelf recognition" }).parentElement
        ?.textContent,
    ).toContain("Coming soon");

    const signIn = screen.getAllByRole("link", { name: "Sign in" });
    expect(signIn.length).toBe(3);
    await userEvent.click(signIn[0] as HTMLElement);
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeTruthy();
    expect(history.location.pathname).toBe("/login");
  });

  test("the language switch re-renders the page and keeps the choice", async () => {
    open("/", fakeApi(new FakeServer()));
    const switcher = within(await screen.findByRole("group", { name: "Language" }));
    expect(switcher.getByRole("button", { name: /English/ }).getAttribute("aria-pressed")).toBe(
      "true",
    );

    await userEvent.click(switcher.getByRole("button", { name: /Русский/ }));
    expect(screen.getByRole("heading", { level: 1, name: /Полевой мерчандайзинг/ })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Войти" }).length).toBe(3);
    expect(localStorage.getItem(LANGUAGE_KEY)).toBe("ru");
    expect(document.title).toBe("OctoSFA: полевой мерчандайзинг, который работает без связи");
  });

  test("the signed in go from `/` to their projects, as before", async () => {
    const history = open("/", await signedIn());
    await screen.findByRole("link", { name: "Projects" });
    expect(history.location.pathname).toBe("/projects");
  });

  test("the signed in open the showcase at /features and go back to the admin", async () => {
    const history = open("/features", await signedIn());
    expect(await screen.findByRole("heading", { level: 2, name: "Back to work" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
    const links = screen.getAllByRole("link", { name: "Open the admin" });
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "/projects",
      "/projects",
      "/projects",
    ]);
    await userEvent.click(links[0] as HTMLElement);
    expect(history.location.pathname).toBe("/projects");
  });

  test("signing out elsewhere turns the page of the signed in into the guest one", async () => {
    const api = await signedIn();
    open("/features", api);
    await screen.findByRole("heading", { level: 2, name: "Back to work" });
    await act(() => api.signOut());
    expect(
      await screen.findByRole("heading", { level: 2, name: "Already working with us?" }),
    ).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Sign in" }).length).toBe(3);
  });

  test("blocks are visible without IntersectionObserver, and each section waits for it", async () => {
    open("/features", fakeApi(new FakeServer()));
    await screen.findByRole("heading", { level: 1 });
    const sections = document.querySelectorAll("section");
    expect(sections.length).toBeGreaterThan(4);
    // jsdom has no IntersectionObserver: every section is shown at once.
    for (const section of sections) expect(section.hasAttribute("data-shown")).toBe(true);
  });

  test("a section starts its motion once it comes into view", async () => {
    const watched: { section: Element; seen: IntersectionObserverCallback }[] = [];
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(private seen: IntersectionObserverCallback) {}
        observe(section: Element) {
          watched.push({ section, seen: this.seen });
        }
        disconnect() {}
        unobserve() {}
      },
    );
    try {
      open("/", fakeApi(new FakeServer()));
      await screen.findByRole("heading", { level: 1 });
      const features = document.getElementById("features") as HTMLElement;
      expect(features.hasAttribute("data-shown")).toBe(false);
      const entry = watched.find((w) => w.section === features);
      act(() =>
        entry?.seen(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        ),
      );
      expect(features.hasAttribute("data-shown")).toBe(true);
      expect(document.getElementById("how")?.hasAttribute("data-shown")).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
