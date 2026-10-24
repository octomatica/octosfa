// «Chats» of a project (task M.8, ADR-0108) on a fake API and a fake WebSocket: the menu item with
// unread messages, the list and the chat, sending with «Retry», reply, delete, read marks, the
// read-only «Announcements», new chats and groups, members, «Send to chat» and realtime events
// (scenarios C-1, C-3, C-5 without attachments).
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "@/app";
import type { Api } from "@/lib/api";
import type { Chat, ChatDetails, ChatMember, ChatMessage } from "@/lib/chat";
import type { SessionUser } from "@/lib/session";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  projectAdmin,
  sessionBody,
  user,
} from "@/testing/fake-api";
import { projectMenu } from "@/testing/project-menu";

const API = "/api/admin/v1";
const P = `${API}/projects/${IDS.project}`;
const PROJECT = {
  id: IDS.project,
  tenant_id: IDS.tenant,
  name: "Demo Merch",
  status: "active",
  timezone: "Europe/Warsaw",
  language: "en",
  photo_retention_months: 12,
  created_at: "2026-10-15T08:00:00.000Z",
};
const ME = IDS.user;
const ANNA = { id: "0c000000-0000-4000-8000-000000000005", name: "Anna Field" };
const SAM = { id: "0c000000-0000-4000-8000-000000000004", name: "Sam Super" };
const id = (prefix: string, n: number) =>
  `${prefix}000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ANNOUNCEMENTS = id("1f", 1);
const TEAM = id("1f", 2);
const DIRECT = id("1f", 3);
const GROUP_ID = id("1f", 4);
const TASK = id("1a", 1);

const NOW = Date.now();
const today = (minutes = 0) => new Date(NOW - minutes * 60_000).toISOString();
const yesterday = new Date(NOW - 86_400_000 - 3_600_000).toISOString();

const chat = (overrides: Partial<Chat> & Pick<Chat, "id" | "kind">): Chat => ({
  title: null,
  peer: null,
  supervisor: null,
  last_seq: 0,
  read_seq: 0,
  unread_count: 0,
  last_message: null,
  can_write: true,
  created_at: "2026-10-20T08:00:00.000Z",
  ...overrides,
});

const member = (
  p: { id: string; name: string },
  read_seq: number,
  extra: Partial<ChatMember> = {},
) => ({ ...p, role: "field_worker", read_seq, active: true, ...extra }) as ChatMember;

const message = (
  seq: number,
  chatId: string,
  overrides: Partial<ChatMessage> = {},
): ChatMessage => ({
  id: id("2b", chatId === DIRECT ? seq : 100 + seq),
  chat_id: chatId,
  seq,
  author: ANNA,
  text: `Message ${seq}`,
  reply_to: null,
  entity: null,
  attachments: [],
  created_at: today(10 - seq),
  deleted_at: null,
  read_count: 0,
  ...overrides,
});

const LIST: Chat[] = [
  chat({
    id: DIRECT,
    kind: "direct",
    peer: ANNA,
    last_seq: 3,
    read_seq: 1,
    unread_count: 2,
    last_message: { ...message(3, DIRECT), entity: null },
  }),
  chat({ id: TEAM, kind: "team", supervisor: SAM, last_seq: 5, read_seq: 5 }),
  chat({
    id: ANNOUNCEMENTS,
    kind: "announcements",
    last_seq: 1,
    read_seq: 1,
    last_message: { ...message(1, ANNOUNCEMENTS, { author: { id: ME, name: "Test user" } }) },
  }),
];

const details = (
  c: Chat,
  members: ChatMember[],
  extra: Partial<ChatDetails> = {},
): ChatDetails => ({
  ...c,
  members,
  can_manage: false,
  ...extra,
});

const DIRECT_HISTORY = [
  message(1, DIRECT, { created_at: yesterday, text: "Shelf is empty" }),
  message(2, DIRECT, {
    author: { id: ME, name: "Test user" },
    text: "Restock please",
    reply_to: { id: id("2b", 1), seq: 1, author: ANNA, text: "Shelf is empty", deleted: false },
  }),
  message(3, DIRECT, { text: "Done", entity: { kind: "task", id: TASK } }),
];

/** A fake browser WebSocket: the tests play the server. */
class TestSocket {
  static all: TestSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  readonly sent: Record<string, unknown>[] = [];
  constructor(readonly url: string) {
    TestSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.onclose = null;
  }
  frame(value: unknown) {
    this.onmessage?.({ data: JSON.stringify(value) });
  }
}

beforeEach(() => {
  TestSocket.all = [];
  vi.stubGlobal("WebSocket", TestSocket);
});
afterEach(() => vi.unstubAllGlobals());

function server(list: Chat[] = LIST) {
  const history: Record<string, ChatMessage[]> = { [DIRECT]: [...DIRECT_HISTORY] };
  const fake = new FakeServer()
    .on(`GET ${P}`, () => json(200, PROJECT))
    .on(`GET ${P}/chats`, () =>
      json(200, { chats: list, unread_total: list.reduce((n, c) => n + c.unread_count, 0) }),
    )
    .on(`GET ${P}/chats/${DIRECT}`, () =>
      json(
        200,
        details(list[0] as Chat, [member({ id: ME, name: "Test user" }, 2), member(ANNA, 2)]),
      ),
    )
    .on(`GET ${P}/chats/${DIRECT}/messages`, (r) => {
      const after = Number(new URL(r.url).searchParams.get("after") ?? "-1");
      const rows = (history[DIRECT] ?? []).filter((m) => m.seq > after);
      return json(200, { messages: rows, has_more: false, last_seq: 3, read_seq: 1 });
    })
    .on(`POST ${P}/chats/${DIRECT}/read`, () => json(200, { read_seq: 3, unread_count: 0 }))
    .on(`GET ${P}/tasks/${TASK}`, () =>
      json(200, {
        id: TASK,
        description: "Put up the promo stand",
        outlet: { id: id("0d", 1), external_code: "S1", name: "Shop 1", address: "", city: "" },
      }),
    );
  return { fake, history };
}

async function open(fake: FakeServer, path: string, who: SessionUser = projectAdmin()) {
  const body = sessionBody(who);
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api: Api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({ initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

const requestsOf = (fake: FakeServer, route: string) =>
  fake.requests.filter((r) => `${r.method} ${new URL(r.url).pathname}` === route);

const supervisor = () =>
  user({ memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "supervisor" }] });

const CHATS = `/projects/${IDS.project}/chats`;

describe("menu", () => {
  test("«Chats» under Field work with the unread count, opening the screen", async () => {
    const { fake } = server();
    await open(fake, `/projects/${IDS.project}/visits`);
    const menu = await projectMenu();
    const link = await menu.findByRole("link", { name: /^Chats\s*2 unread$/ });
    expect(link.getAttribute("href")).toBe(CHATS);
  });

  test("messenger off (403): no item; the observer does not even ask", async () => {
    const fake = new FakeServer()
      .on(`GET ${P}`, () => json(200, PROJECT))
      .on(`GET ${P}/chats`, () =>
        json(403, {
          statusCode: 403,
          error: "Forbidden",
          message: "Off",
          code: "messenger_disabled",
        }),
      );
    await open(fake, `/projects/${IDS.project}/visits`);
    const menu = await projectMenu();
    await waitFor(() => expect(requestsOf(fake, `GET ${P}/chats`)).toHaveLength(1));
    expect(menu.queryByRole("link", { name: /^Chats/ })).toBeNull();
    expect(TestSocket.all).toHaveLength(0);
  });

  test("the observer: no item, no request; the screen says the messenger is not for them", async () => {
    const { fake } = server();
    const observer = user({
      memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "observer" }],
    });
    await open(fake, CHATS, observer);
    expect(await screen.findByText("The messenger is off in this project.")).toBeTruthy();
    expect(requestsOf(fake, `GET ${P}/chats`)).toHaveLength(0);
  });
});

describe("list and chat", () => {
  test("names, previews, counters; the chat with days, reply, card and read mark; read up to the last", async () => {
    const { fake } = server();
    await open(fake, CHATS);
    const list = await screen.findByRole("region", { name: "Chats" });
    const items = within(list).getAllByRole("button", { name: /Anna|Team|Announcements/ });
    expect(items.map((b) => b.textContent)).toEqual([
      expect.stringMatching(/^AFAnna Field\d\d:\d\dMessage 322 unread$/),
      "Team of Sam SuperNo messages yet",
      expect.stringMatching(/^Announcements\d\d:\d\dYou: Message 1$/),
    ]);
    expect(within(list).getByText("2 unread")).toBeTruthy();

    const u = userEvent.setup();
    await u.type(within(list).getByLabelText("Name or chat"), "team");
    expect(within(list).queryByText("Anna Field")).toBeNull();
    await u.clear(within(list).getByLabelText("Name or chat"));
    await u.click(within(list).getByRole("button", { name: /Anna Field/ }));

    const log = await screen.findByRole("log", { name: "Messages" });
    expect(within(log).getByText("Yesterday")).toBeTruthy();
    expect(within(log).getByText("Today")).toBeTruthy();
    const mine = within(log).getByRole("article", { name: "You: Restock please" });
    expect(mine.textContent).toContain("Anna FieldShelf is empty");
    expect(mine.textContent).toContain("· Read");
    const card = within(log).getByRole("link", { name: /Put up the promo stand/ });
    expect(card.getAttribute("href")).toBe(`/projects/${IDS.project}/tasks/${TASK}`);
    await waitFor(() => expect(requestsOf(fake, `POST ${P}/chats/${DIRECT}/read`)).toHaveLength(1));
    expect(await requestsOf(fake, `POST ${P}/chats/${DIRECT}/read`)[0]?.json()).toEqual({ seq: 3 });
  });

  test("send with Enter by the client's id; refused by the network — «Not sent», «Retry» the same id", async () => {
    const { fake, history } = server();
    let fail = true;
    const sent: Request[] = [];
    fake.onMatch("PUT", new RegExp(`^${P}/chats/${DIRECT}/messages/`), async (r) => {
      sent.push(r.clone());
      if (fail) throw new TypeError("Failed to fetch");
      const body = await r.json();
      const saved = message(4, DIRECT, {
        id: new URL(r.url).pathname.split("/").at(-1) as string,
        author: { id: ME, name: "Test user" },
        text: body.text,
      });
      history[DIRECT]?.push(saved);
      return json(200, saved);
    });
    await open(fake, `${CHATS}?chat=${DIRECT}`);
    const box = await screen.findByLabelText("Message");
    const u = userEvent.setup();
    await u.type(box, "On my way{Enter}");
    expect(await screen.findByText("Not sent")).toBeTruthy();
    expect((box as HTMLTextAreaElement).value).toBe("");
    const firstId = new URL(sent[0]?.url ?? "").pathname.split("/").at(-1);
    expect(await sent[0]?.json()).toEqual({
      text: "On my way",
      reply_to_id: null,
      entity: null,
      attachment_ids: [],
    });

    fail = false;
    await u.click(screen.getByRole("button", { name: "Retry" }));
    const log = screen.getByRole("log", { name: "Messages" });
    await waitFor(() => expect(within(log).queryByText("Not sent")).toBeNull());
    expect(within(log).getAllByRole("article", { name: "You: On my way" })).toHaveLength(1);
    expect(new URL(sent[1]?.url ?? "").pathname.split("/").at(-1)).toBe(firstId);
  });
});

describe("reply, delete and read-only chats", () => {
  test("reply quotes the message and sends its id; delete asks, then «Message deleted»", async () => {
    const { fake, history } = server();
    let body: unknown;
    fake.onMatch("PUT", new RegExp(`^${P}/chats/${DIRECT}/messages/`), async (r) => {
      body = await r.json();
      const saved = message(4, DIRECT, {
        id: new URL(r.url).pathname.split("/").at(-1) as string,
        author: { id: ME, name: "Test user" },
        text: "Thanks",
        reply_to: { id: id("2b", 3), seq: 3, author: ANNA, text: "Done", deleted: false },
      });
      history[DIRECT]?.push(saved);
      return json(200, saved);
    });
    const mine = DIRECT_HISTORY[1] as ChatMessage;
    fake.on(`DELETE ${P}/chats/${DIRECT}/messages/${mine.id}`, () =>
      json(200, { ...mine, text: "", reply_to: null, deleted_at: today() }),
    );
    await open(fake, `${CHATS}?chat=${DIRECT}`);
    const log = await screen.findByRole("log", { name: "Messages" });
    const u = userEvent.setup();
    const done = within(log).getByRole("article", { name: "Anna Field: Done" });
    await u.click(within(done.parentElement as HTMLElement).getByRole("button", { name: "Reply" }));
    expect(screen.getByText("Reply to Anna Field")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Cancel reply" }));
    expect(screen.queryByText("Reply to Anna Field")).toBeNull();
    await u.click(within(done.parentElement as HTMLElement).getByRole("button", { name: "Reply" }));
    await u.type(screen.getByLabelText("Message"), "Thanks");
    await u.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(body).toEqual({
        text: "Thanks",
        reply_to_id: id("2b", 3),
        entity: null,
        attachment_ids: [],
      }),
    );
    expect(await within(log).findByRole("article", { name: "You: Thanks" })).toBeTruthy();

    const own = within(log).getByRole("article", { name: "You: Restock please" });
    // Others' messages have no «Delete».
    expect(
      within(done.parentElement as HTMLElement).queryByRole("button", { name: "Delete" }),
    ).toBeNull();
    await u.click(within(own.parentElement as HTMLElement).getByRole("button", { name: "Delete" }));
    const ask = screen.getByRole("group", { name: "Delete" });
    expect(ask.textContent).toContain("Delete this message for everyone?");
    await u.click(within(ask).getByRole("button", { name: "Delete" }));
    expect(await within(log).findByRole("article", { name: "You: Message deleted" })).toBeTruthy();
  });

  test("a refused send says why: «You cannot write in this chat.»", async () => {
    const { fake } = server();
    fake.onMatch("PUT", new RegExp(`^${P}/chats/${DIRECT}/messages/`), () =>
      json(403, { statusCode: 403, error: "Forbidden", message: "No", code: "read_only" }),
    );
    await open(fake, `${CHATS}?chat=${DIRECT}`);
    await userEvent.type(await screen.findByLabelText("Message"), "Hello{Enter}");
    expect(await screen.findByText("You cannot write in this chat.")).toBeTruthy();
    expect(screen.getByText("Not sent")).toBeTruthy();
  });

  test("«Announcements» for a supervisor: read only, «Read by N of M» for the Project admin's own", async () => {
    const list = [
      chat({
        id: ANNOUNCEMENTS,
        kind: "announcements",
        last_seq: 1,
        read_seq: 1,
        can_write: false,
      }),
    ];
    const { fake } = server(list);
    fake
      .on(`GET ${P}/chats/${ANNOUNCEMENTS}`, () =>
        json(
          200,
          details(list[0] as Chat, [member({ id: ME, name: "Test user" }, 1), member(ANNA, 0)]),
        ),
      )
      .on(`GET ${P}/chats/${ANNOUNCEMENTS}/messages`, () =>
        json(200, {
          messages: [message(1, ANNOUNCEMENTS, { author: SAM, text: "New planogram" })],
          has_more: false,
          last_seq: 1,
          read_seq: 1,
        }),
      );
    await open(fake, `${CHATS}?chat=${ANNOUNCEMENTS}`, supervisor());
    expect(await screen.findByText("Only the Project admin writes in Announcements.")).toBeTruthy();
    expect(screen.queryByLabelText("Message")).toBeNull();
    const post = screen.getByRole("article", { name: "Sam Super: New planogram" });
    expect(
      within(post.parentElement as HTMLElement).queryByRole("button", { name: "Reply" }),
    ).toBeNull();
    expect(screen.getByText(/2 members · everyone in the project/)).toBeTruthy();
  });

  test("a team chat: «Read by N of M» counts active members but the author; a closed direct chat", async () => {
    const list = [
      chat({
        id: TEAM,
        kind: "team",
        supervisor: { id: ME, name: "Test user" },
        last_seq: 5,
        read_seq: 5,
      }),
      chat({ id: DIRECT, kind: "direct", peer: ANNA, last_seq: 0, can_write: false }),
    ];
    const { fake } = server(list);
    fake
      .on(`GET ${P}/chats/${TEAM}`, () =>
        json(
          200,
          details(list[0] as Chat, [
            member({ id: ME, name: "Test user" }, 5, { role: "supervisor" }),
            member(SAM, 5),
            member(ANNA, 3),
            member({ id: id("0c", 9), name: "Gone Worker" }, 5, { active: false }),
          ]),
        ),
      )
      .on(`GET ${P}/chats/${TEAM}/messages`, () =>
        json(200, {
          messages: [message(5, TEAM, { author: { id: ME, name: "Test user" }, text: "Team, hi" })],
          has_more: true,
          last_seq: 5,
          read_seq: 5,
        }),
      )
      .on(`GET ${P}/chats/${DIRECT}`, () => json(200, details(list[1] as Chat, [member(ANNA, 0)])))
      .on(`GET ${P}/chats/${DIRECT}/messages`, () =>
        json(200, { messages: [], has_more: false, last_seq: 0, read_seq: 0 }),
      );
    await open(fake, `${CHATS}?chat=${TEAM}`, supervisor());
    const post = await screen.findByRole("article", { name: "You: Team, hi" });
    expect(post.textContent).toContain("Read by 1 of 2");
    expect(screen.getByRole("heading", { name: "My team" })).toBeTruthy();
    // The former member is not counted.
    expect(screen.getByText(/3 members · members follow the team structure/)).toBeTruthy();

    // Older pages are asked with `before`.
    fake.on(`GET ${P}/chats/${TEAM}/messages`, () =>
      json(200, {
        messages: [message(4, TEAM, { text: "Earlier" })],
        has_more: false,
        last_seq: 5,
        read_seq: 5,
      }),
    );
    const u = userEvent.setup();
    await u.click(screen.getByRole("button", { name: "Show earlier messages" }));
    expect(await screen.findByRole("article", { name: "Anna Field: Earlier" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show earlier messages" })).toBeNull();
    expect(
      new URL(
        requestsOf(fake, `GET ${P}/chats/${TEAM}/messages`).at(-1)?.url ?? "",
      ).searchParams.get("before"),
    ).toBe("5");

    // The team chat's members: no adding or removing by hand.
    await u.click(screen.getByRole("button", { name: "Members" }));
    const panel = screen.getByRole("complementary", { name: "Members" });
    expect(within(panel).getByText(/Gone Worker/).textContent).toContain("deactivated");
    expect(within(panel).queryByRole("button", { name: "Add members" })).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Leave group" })).toBeNull();
    await u.click(within(panel).getByRole("button", { name: "Close" }));

    await u.click(screen.getByRole("button", { name: /Anna Field/ }));
    expect(
      await screen.findByText("This conversation is closed: you are no longer in the same team."),
    ).toBeTruthy();
    expect(screen.getByText("No messages yet", { selector: "p" })).toBeTruthy();
  });

  test("a chat that is not the user's any more (404)", async () => {
    const { fake } = server();
    const gone = id("1f", 99);
    fake
      .on(`GET ${P}/chats/${gone}`, () =>
        json(404, { statusCode: 404, error: "Not Found", message: "No" }),
      )
      .on(`GET ${P}/chats/${gone}/messages`, () =>
        json(404, { statusCode: 404, error: "Not Found", message: "No" }),
      );
    await open(fake, `${CHATS}?chat=${gone}`);
    expect(await screen.findByText("This chat is not available to you any more.")).toBeTruthy();
  });
});

describe("attachments", () => {
  const attachInput = () => document.querySelector('input[type="file"]') as HTMLInputElement;
  const saved = (a: { id: string; kind: "photo" | "file"; name: string }, minutes = 15) => ({
    id: a.id,
    kind: a.kind,
    content_type: a.kind === "photo" ? "image/jpeg" : "application/pdf",
    size_bytes: 2048,
    file_name: a.name,
    deleted: false,
    url: `https://b2.example.test/${a.name}`,
    preview_url: a.kind === "photo" ? `https://b2.example.test/${a.name}_400` : null,
    links_expire_at: new Date(Date.now() + minutes * 60_000).toISOString(),
  });

  test("photos and files go first by their own ids, then the message names them; «Retry» does not upload again", async () => {
    const { fake, history } = server();
    const uploads: { id: string; body: Record<string, string> }[] = [];
    let failPdf = true;
    fake.onMatch("PUT", new RegExp(`^${P}/chats/${DIRECT}/attachments/`), async (r) => {
      const attachmentId = new URL(r.url).pathname.split("/").at(-1) as string;
      const body = await r.json();
      uploads.push({ id: attachmentId, body });
      if (body.file_name === "plan.pdf" && failPdf) throw new TypeError("Failed to fetch");
      return json(
        201,
        saved({
          id: attachmentId,
          kind: body.content_type === "image/jpeg" ? "photo" : "file",
          name: body.file_name,
        }),
      );
    });
    const messages: Record<string, unknown>[] = [];
    fake.onMatch("PUT", new RegExp(`^${P}/chats/${DIRECT}/messages/`), async (r) => {
      const body = await r.json();
      messages.push(body);
      const ids = body.attachment_ids as string[];
      const m = message(4, DIRECT, {
        id: new URL(r.url).pathname.split("/").at(-1) as string,
        author: { id: ME, name: "Test user" },
        text: body.text,
        attachments: [
          saved({ id: ids[0] as string, kind: "photo", name: "shelf.jpg" }),
          saved({ id: ids[1] as string, kind: "file", name: "plan.pdf" }),
        ] as ChatMessage["attachments"],
      });
      history[DIRECT]?.push(m);
      return json(200, m);
    });
    await open(fake, `${CHATS}?chat=${DIRECT}`);
    await screen.findByLabelText("Message");
    const u = userEvent.setup({ applyAccept: false });
    await u.upload(attachInput(), [
      new File(["jpeg"], "shelf.jpg", { type: "image/jpeg" }),
      new File(["png"], "shot.png", { type: "image/png" }),
      new File(["pdf"], "plan.pdf", { type: "application/pdf" }),
    ]);
    expect(
      screen.getByText("shot.png: only JPEG photos and PDF, XLSX, XLS, CSV files."),
    ).toBeTruthy();
    const chosen = screen.getByRole("list", { name: "Attachments" });
    expect(within(chosen).getByText("shelf.jpg")).toBeTruthy();
    expect(within(chosen).getByText("plan.pdf")).toBeTruthy();

    // Photos and files alone are a message.
    await u.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Not sent")).toBeTruthy();
    expect(screen.getByRole("article", { name: "You: Photo, plan.pdf" })).toBeTruthy();
    expect(uploads.map((x) => x.body.file_name)).toEqual(["shelf.jpg", "plan.pdf"]);
    expect(uploads[0]?.body).toEqual({
      content_type: "image/jpeg",
      file_name: "shelf.jpg",
      content_base64: btoa("jpeg"),
    });
    expect(messages).toHaveLength(0);

    failPdf = false;
    await u.click(screen.getByRole("button", { name: "Retry" }));
    const log = screen.getByRole("log", { name: "Messages" });
    const sent = await within(log).findByRole("article", { name: "You: Photo, plan.pdf" });
    await waitFor(() => expect(within(log).queryByText("Not sent")).toBeNull());
    // The photo was not uploaded again; the message names both in their order.
    expect(uploads.map((x) => x.body.file_name)).toEqual(["shelf.jpg", "plan.pdf", "plan.pdf"]);
    expect(messages[0]).toMatchObject({
      text: "",
      attachment_ids: [uploads[0]?.id, uploads[1]?.id],
    });
    expect(
      within(sent).getByRole("link", { name: "Open photo shelf.jpg" }).getAttribute("href"),
    ).toBe("https://b2.example.test/shelf.jpg");
    expect(within(sent).getByRole("link", { name: "Download plan.pdf" })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Attachments" })).toBeNull();
  });

  test("history: expired links are read again; a removed file says so; a chip comes off the input", async () => {
    const { fake, history } = server();
    const old = saved({ id: id("3a", 1), kind: "file", name: "old.pdf" }, -1);
    history[DIRECT]?.push(
      message(4, DIRECT, {
        text: "Files",
        attachments: [
          old,
          {
            ...saved({ id: id("3a", 2), kind: "photo", name: "gone.jpg" }),
            deleted: true,
            url: null,
            preview_url: null,
            links_expire_at: null,
          },
        ] as ChatMessage["attachments"],
      }),
    );
    fake.on(`GET ${P}/chats/${DIRECT}/attachments/${id("3a", 1)}`, () =>
      json(200, {
        ...old,
        url: "https://b2.example.test/fresh.pdf",
        links_expire_at: new Date(Date.now() + 900_000).toISOString(),
      }),
    );
    await open(fake, `${CHATS}?chat=${DIRECT}`);
    const post = await screen.findByRole("article", { name: "Anna Field: Files" });
    const download = await within(post).findByRole("link", { name: "Download old.pdf" });
    expect(download.getAttribute("href")).toBe("https://b2.example.test/fresh.pdf");
    expect(within(post).getByText("Removed after the storage period")).toBeTruthy();
    expect(within(post).queryByRole("link", { name: /gone\.jpg/ })).toBeNull();

    const u = userEvent.setup();
    await u.upload(attachInput(), new File(["a"], "a.csv", { type: "text/csv" }));
    await u.click(screen.getByRole("button", { name: "Remove a.csv" }));
    expect(screen.queryByRole("list", { name: "Attachments" })).toBeNull();
  });

  test("links about to expire are read again while the chat is open; more than 10 files are refused", async () => {
    const { fake, history } = server();
    const soon = saved({ id: id("3a", 3), kind: "file", name: "soon.pdf" });
    history[DIRECT]?.push(
      message(4, DIRECT, {
        text: "Soon",
        attachments: [
          { ...soon, links_expire_at: new Date(Date.now() + 31_000).toISOString() },
        ] as ChatMessage["attachments"],
      }),
    );
    fake.on(`GET ${P}/chats/${DIRECT}/attachments/${id("3a", 3)}`, () =>
      json(200, { ...soon, url: "https://b2.example.test/renewed.pdf" }),
    );
    await open(fake, `${CHATS}?chat=${DIRECT}`);
    const post = await screen.findByRole("article", { name: "Anna Field: Soon" });
    const link = within(post).getByRole("link", { name: "Download soon.pdf" });
    expect(link.getAttribute("href")).toBe("https://b2.example.test/soon.pdf");
    await waitFor(
      () =>
        expect(
          within(post).getByRole("link", { name: "Download soon.pdf" }).getAttribute("href"),
        ).toBe("https://b2.example.test/renewed.pdf"),
      { timeout: 4000 },
    );

    const u = userEvent.setup();
    const files = Array.from(
      { length: 11 },
      (_, n) => new File(["x"], `f${n}.csv`, { type: "text/csv" }),
    );
    await u.upload(attachInput(), files);
    const chosen = screen.getByRole("list", { name: "Attachments" });
    expect(within(chosen).getAllByRole("listitem")).toHaveLength(10);
    expect(screen.getByText("Up to 10 photos and files in a message.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Attach" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    await u.click(screen.getByRole("button", { name: "Remove f0.csv" }));
    expect(screen.queryByText("Up to 10 photos and files in a message.")).toBeNull();
  });
});

describe("new chats, groups and members", () => {
  const CONTACTS = [
    { ...ANNA, role: "field_worker" },
    { ...SAM, role: "supervisor" },
  ];

  test("a direct chat with a contact opens it", async () => {
    const { fake } = server();
    fake
      .on(`GET ${P}/chat-contacts`, () => json(200, CONTACTS))
      .on(`POST ${P}/direct-chats`, () =>
        json(
          200,
          details(LIST[0] as Chat, [member({ id: ME, name: "Test user" }, 2), member(ANNA, 2)]),
        ),
      );
    const history = await open(fake, CHATS);
    expect(await screen.findByText("Choose a chat on the left.")).toBeTruthy();
    const u = userEvent.setup();
    await u.click(screen.getByRole("button", { name: "New chat" }));
    const panel = screen.getByRole("region", { name: "New chat" });
    await u.type(within(panel).getByLabelText("Search by name"), "zz");
    expect(within(panel).getByText("No chat matches the search.")).toBeTruthy();
    await u.clear(within(panel).getByLabelText("Search by name"));
    await u.click(await within(panel).findByRole("button", { name: "Chat with Anna Field" }));
    expect(await screen.findByRole("log", { name: "Messages" })).toBeTruthy();
    expect(await requestsOf(fake, `POST ${P}/direct-chats`)[0]?.json()).toEqual({
      user_id: ANNA.id,
    });
    expect(history.location.search).toContain(DIRECT);
  });

  test("a group: name and members; the author adds and removes members, anyone leaves", async () => {
    const { fake } = server();
    const group = chat({ id: GROUP_ID, kind: "group", title: "Weekend crew" });
    const members = [
      member({ id: ME, name: "Test user" }, 0, { role: "project_admin" }),
      member(ANNA, 0),
    ];
    let body: unknown;
    fake
      .on(`GET ${P}/chat-contacts`, () => json(200, CONTACTS))
      .on(`POST ${P}/group-chats`, async (r) => {
        body = await r.json();
        return json(201, details(group, members, { can_manage: true }));
      })
      .on(`GET ${P}/chats/${GROUP_ID}`, () =>
        json(200, details(group, members, { can_manage: true })),
      )
      .on(`GET ${P}/chats/${GROUP_ID}/messages`, () =>
        json(200, { messages: [], has_more: false, last_seq: 0, read_seq: 0 }),
      )
      .on(`POST ${P}/chats/${GROUP_ID}/members`, () =>
        json(200, details(group, [...members, member(SAM, 0)], { can_manage: true })),
      )
      .on(
        `DELETE ${P}/chats/${GROUP_ID}/members/${ANNA.id}`,
        () => new Response(null, { status: 204 }),
      )
      .on(`DELETE ${P}/chats/${GROUP_ID}/members/${ME}`, () => new Response(null, { status: 204 }));
    const history = await open(fake, CHATS);
    const u = userEvent.setup();
    await u.click(await screen.findByRole("button", { name: "New chat" }));
    const panel = screen.getByRole("region", { name: "New chat" });
    await u.click(within(panel).getByRole("radio", { name: "Group" }));
    await u.type(within(panel).getByLabelText("Group name"), "Weekend crew");
    await u.click(within(panel).getByRole("button", { name: "Create group" }));
    expect(within(panel).getByRole("alert").textContent).toBe("Choose at least one member.");
    await u.click(await within(panel).findByRole("checkbox", { name: /Anna Field/ }));
    await u.click(within(panel).getByRole("button", { name: "Create group" }));
    await waitFor(() => expect(body).toEqual({ title: "Weekend crew", member_ids: [ANNA.id] }));

    await u.click(await screen.findByRole("button", { name: "Members" }));
    const side = await screen.findByRole("complementary", { name: "Members" });
    expect(within(side).getByText(/Test user/).textContent).toContain("(you)");
    await u.click(within(side).getByRole("button", { name: "Add members" }));
    await u.click(await within(side).findByRole("checkbox", { name: /Sam Super/ }));
    // Members already in the group are not offered.
    expect(within(side).queryByRole("checkbox", { name: /Anna Field/ })).toBeNull();
    await u.click(within(side).getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(requestsOf(fake, `POST ${P}/chats/${GROUP_ID}/members`)).toHaveLength(1),
    );
    await u.click(within(side).getByRole("button", { name: "Remove Anna Field" }));
    await waitFor(() =>
      expect(requestsOf(fake, `DELETE ${P}/chats/${GROUP_ID}/members/${ANNA.id}`)).toHaveLength(1),
    );
    await u.click(within(side).getByRole("button", { name: "Leave group" }));
    await u.click(within(side).getByRole("button", { name: "Yes, leave group" }));
    await waitFor(() => expect(history.location.search).not.toContain(GROUP_ID));
    expect(requestsOf(fake, `DELETE ${P}/chats/${GROUP_ID}/members/${ME}`)).toHaveLength(1);
  });
});

describe("«Send to chat» and realtime", () => {
  test("from a task: the card waits for the chat, goes with the next message, then leaves the input", async () => {
    const { fake, history } = server();
    let body: unknown;
    fake.onMatch("PUT", new RegExp(`^${P}/chats/${DIRECT}/messages/`), async (r) => {
      body = await r.json();
      const saved = message(4, DIRECT, {
        id: new URL(r.url).pathname.split("/").at(-1) as string,
        author: { id: ME, name: "Test user" },
        text: "",
        entity: { kind: "task", id: TASK },
      });
      history[DIRECT]?.push(saved);
      return json(200, saved);
    });
    fake.on(`GET ${P}/tasks/${TASK}`, () =>
      json(200, {
        id: TASK,
        outlet: {
          id: id("0d", 1),
          external_code: "S1",
          name: "Shop 1",
          address: "Main 1",
          city: "Warsaw",
        },
        assignee: ANNA,
        author: SAM,
        due_date: "2026-10-30",
        description: "Put up the promo stand",
        photo_required: false,
        status: "open",
        done_at: null,
        done_visit_id: null,
        cancelled_at: null,
        has_example_photo: false,
        created_at: "2026-10-20T08:00:00.000Z",
        example_photo_url: null,
        example_photo_deleted_at: null,
        results: [],
        can_change: true,
      }),
    );
    await open(fake, `/projects/${IDS.project}/tasks/${TASK}`);
    const u = userEvent.setup();
    await u.click(await screen.findByRole("link", { name: "Send to chat" }));
    expect(
      await screen.findByText("Choose a chat: the card goes with your next message."),
    ).toBeTruthy();
    await u.click(screen.getByRole("button", { name: /Anna Field/ }));
    const input = await screen.findByLabelText("Message");
    const composer = input.closest("div.grid") as HTMLElement;
    expect(within(composer).getByRole("link", { name: /Put up the promo stand/ })).toBeTruthy();
    // A card alone may go: no text needed.
    await u.click(within(composer).getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(body).toEqual({
        text: "",
        reply_to_id: null,
        entity: { kind: "task", id: TASK },
        attachment_ids: [],
      }),
    );
    await waitFor(() =>
      expect(within(composer).queryByRole("button", { name: "Remove card" })).toBeNull(),
    );
  });

  test("someone else's message numbered before the user's sent one is read, not skipped", async () => {
    const { fake, history } = server();
    fake.onMatch("PUT", new RegExp(`^${P}/chats/${DIRECT}/messages/`), async (r) => {
      const body = await r.json();
      // Anna wrote 4 a moment earlier; its event has not come yet.
      const theirs = message(4, DIRECT, { text: "Their news" });
      const mine = message(5, DIRECT, {
        id: new URL(r.url).pathname.split("/").at(-1) as string,
        author: { id: ME, name: "Test user" },
        text: body.text,
      });
      history[DIRECT]?.push(theirs, mine);
      return json(200, mine);
    });
    await open(fake, `${CHATS}?chat=${DIRECT}`);
    const log = await screen.findByRole("log", { name: "Messages" });
    await userEvent.setup().type(await screen.findByLabelText("Message"), "Mine{Enter}");
    expect(
      await within(log).findByRole("article", { name: "Anna Field: Their news" }),
    ).toBeTruthy();
    expect(within(log).getByRole("article", { name: "You: Mine" })).toBeTruthy();
    const reads = requestsOf(fake, `GET ${P}/chats/${DIRECT}/messages`);
    expect(new URL(reads.at(-1)?.url ?? "").searchParams.get("after")).toBe("3");
  });

  test("an event reads after the first gap; a deletion older than the loaded part waits for «Show earlier»", async () => {
    const { fake, history } = server();
    const rows = () => history[DIRECT] ?? [];
    fake.on(`GET ${P}/chats/${DIRECT}/messages`, (r) => {
      const q = new URL(r.url).searchParams;
      const page = (messages: ChatMessage[], has_more: boolean) =>
        json(200, { messages, has_more, last_seq: rows().length, read_seq: 1 });
      if (q.has("before"))
        return page(
          rows().filter((m) => m.seq < Number(q.get("before"))),
          false,
        );
      if (q.has("after"))
        return page(
          rows().filter((m) => m.seq > Number(q.get("after"))),
          false,
        );
      // The first page: only the newest message, older ones behind «Show earlier».
      return page(rows().slice(-1), true);
    });
    await open(fake, `${CHATS}?chat=${DIRECT}`);
    const log = await screen.findByRole("log", { name: "Messages" });
    await within(log).findByRole("article", { name: /Done/ });
    await waitFor(() => expect(TestSocket.all).toHaveLength(1));
    const socket = TestSocket.all[0] as TestSocket;
    socket.onopen?.();

    const list = rows();
    list[0] = { ...(list[0] as ChatMessage), text: "", deleted_at: today() };
    const before = requestsOf(fake, `GET ${P}/chats/${DIRECT}/messages`).length;
    socket.frame({ type: "message.deleted", chat_id: DIRECT, message_id: id("2b", 1), seq: 1 });
    // Nothing read or merged for it: the loaded part starts at 3.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(requestsOf(fake, `GET ${P}/chats/${DIRECT}/messages`)).toHaveLength(before);

    await userEvent.setup().click(screen.getByRole("button", { name: "Show earlier messages" }));
    expect(await within(log).findByRole("article", { name: /Restock please/ })).toBeTruthy();
    expect(within(log).getByText("Message deleted")).toBeTruthy();
    const reads = requestsOf(fake, `GET ${P}/chats/${DIRECT}/messages`);
    expect(new URL(reads.at(-1)?.url ?? "").searchParams.get("before")).toBe("3");
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Show earlier messages" })).toBeNull(),
    );
  });

  test("an unsent message stays with its chat when the user opens another one", async () => {
    const { fake } = server();
    fake
      .onMatch("PUT", new RegExp(`^${P}/chats/${DIRECT}/messages/`), () => {
        throw new TypeError("Failed to fetch");
      })
      .on(`GET ${P}/chats/${TEAM}`, () =>
        json(200, details(LIST[1] as Chat, [member({ id: ME, name: "Test user" }, 5)])),
      )
      .on(`GET ${P}/chats/${TEAM}/messages`, () =>
        json(200, { messages: [], has_more: false, last_seq: 5, read_seq: 5 }),
      );
    await open(fake, `${CHATS}?chat=${DIRECT}`);
    const u = userEvent.setup();
    await u.type(await screen.findByLabelText("Message"), "Keep me{Enter}");
    expect(await screen.findByText("Not sent")).toBeTruthy();
    const chats = screen.getByRole("region", { name: "Chats" });
    await u.click(within(chats).getByRole("button", { name: /Team of Sam Super/ }));
    await waitFor(() => expect(screen.queryByText("Not sent")).toBeNull());
    await u.click(within(chats).getByRole("button", { name: /Anna Field/ }));
    expect(await screen.findByText("Not sent")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  test("events re-read REST: a new message, a deletion, a read mark; reconnect reads it all again (C-5)", async () => {
    const { fake, history } = server();
    await open(fake, `${CHATS}?chat=${DIRECT}`);
    const log = await screen.findByRole("log", { name: "Messages" });
    await waitFor(() => expect(TestSocket.all).toHaveLength(1));
    const socket = TestSocket.all[0] as TestSocket;
    expect(socket.url).toBe("wss://api.example.test/api/admin/v1/realtime");
    socket.onopen?.();
    expect(socket.sent[0]).toEqual({ type: "auth", token: "access-1", project_id: IDS.project });
    socket.frame({
      type: "ready",
      user_id: ME,
      expires_at: new Date(Date.now() + 900_000).toISOString(),
    });

    history[DIRECT]?.push(message(4, DIRECT, { text: "Arrived" }));
    const listReads = requestsOf(fake, `GET ${P}/chats`).length;
    socket.frame({
      type: "message.created",
      chat_id: DIRECT,
      message_id: id("2b", 4),
      seq: 4,
      author_id: ANNA.id,
    });
    expect(await within(log).findByRole("article", { name: "Anna Field: Arrived" })).toBeTruthy();
    const reads = requestsOf(fake, `GET ${P}/chats/${DIRECT}/messages`);
    expect(new URL(reads.at(-1)?.url ?? "").searchParams.get("after")).toBe("3");
    await waitFor(() =>
      expect(requestsOf(fake, `GET ${P}/chats`).length).toBeGreaterThan(listReads),
    );
    // The same event again shows nothing twice.
    socket.frame({
      type: "message.created",
      chat_id: DIRECT,
      message_id: id("2b", 4),
      seq: 4,
      author_id: ANNA.id,
    });
    expect(within(log).getAllByRole("article", { name: "Anna Field: Arrived" })).toHaveLength(1);

    const list = history[DIRECT] as ChatMessage[];
    list[3] = { ...(list[3] as ChatMessage), text: "", deleted_at: today() };
    socket.frame({ type: "message.deleted", chat_id: DIRECT, message_id: id("2b", 4), seq: 4 });
    await waitFor(() =>
      expect(within(log).queryByRole("article", { name: "Anna Field: Arrived" })).toBeNull(),
    );

    const chatReads = requestsOf(fake, `GET ${P}/chats/${DIRECT}`).length;
    socket.frame({ type: "chat.read", chat_id: DIRECT, user_id: ANNA.id, read_seq: 4 });
    await waitFor(() =>
      expect(requestsOf(fake, `GET ${P}/chats/${DIRECT}`).length).toBeGreaterThan(chatReads),
    );
    socket.frame({ type: "chat.changed", chat_id: DIRECT });
    socket.frame({ type: "typing", chat_id: DIRECT });

    // A new `ready` after a reconnect (here: the server restarts) reads the whole loaded part again.
    const before = requestsOf(fake, `GET ${P}/chats/${DIRECT}/messages`).length;
    socket.onclose?.({ code: 1012 });
    await waitFor(() => expect(TestSocket.all).toHaveLength(2), { timeout: 3000 });
    const again = TestSocket.all[1] as TestSocket;
    again.onopen?.();
    again.frame({
      type: "ready",
      user_id: ME,
      expires_at: new Date(Date.now() + 900_000).toISOString(),
    });
    await waitFor(() =>
      expect(requestsOf(fake, `GET ${P}/chats/${DIRECT}/messages`).length).toBeGreaterThan(before),
    );
    expect(
      new URL(
        requestsOf(fake, `GET ${P}/chats/${DIRECT}/messages`).at(-1)?.url ?? "",
      ).searchParams.get("after"),
    ).toBe("0");
  });
});
