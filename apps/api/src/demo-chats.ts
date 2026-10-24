// Demo conversation of the messenger on staging (task M.12, ADR-0115): the people of the demo
// project write to each other through the API, as their phones and the admin would, so that the
// owner sees every kind of chat and message before writing himself: «Announcements» from the
// office with a PDF, the team chat of a supervisor with a card of a task, an answer with a quote
// and a photo of the shelf, a direct chat of a field worker with the office, read marks.
//
// Every id is derived from the seed and the names of things, so a rerun sends the same messages
// and the server answers «already there». The tool turns nothing on: the messenger of the project
// stays the Project admin's switch.
import type { App } from "./app.ts";
import { SURFACES } from "./app.ts";
import { stableUuid } from "./demo-visits.ts";

const MOBILE = SURFACES.mobile.prefix;
const ADMIN = SURFACES.admin.prefix;
const APP_VERSION = "99.0.0";

export interface DemoChatDeps {
  app: App;
  /** An access token of the account by email. */
  token(email: string, app: "admin" | "mobile"): Promise<string>;
  /** PUT of the photo to a presigned link of the API; unset — no photo in the team chat. */
  upload?:
    | ((url: string, headers: Record<string, string>, body: Buffer) => Promise<void>)
    | undefined;
  /** A shelf photo for the field worker's answer. */
  photo: Buffer;
  log(line: string): void;
}

export interface DemoChatOptions {
  projectId: string;
  /** The Project admin who writes «Announcements» and answers a field worker. */
  adminEmail: string;
  /** The supervisor whose team chat gets the card and the photo; unset — the first with a team. */
  supervisorEmail?: string | undefined;
  seed: string;
}

export interface DemoChatSummary {
  /** Messages the tool sent (a rerun counts them again: the server keeps one of each). */
  messages: number;
  attachments: number;
  /** Chats the messages went to, by kind. */
  chats: string[];
  /** The id of the demo photo: `expire-demo-chat-files` takes it to show C-8. */
  photoId: string | null;
}

/** The messenger is off in the project, or there is nobody to write. */
export class DemoChatError extends Error {}

interface Person {
  id: string;
  email: string;
  name: string;
  role: string;
  supervisor_id: string | null;
  deactivated_at: string | null;
}

interface ChatRow {
  id: string;
  kind: string;
}

/** A one-page PDF with the planogram's name: the API takes any bytes of the declared type. */
const PLANOGRAM_PDF = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
);

export async function seedDemoChats(
  deps: DemoChatDeps,
  options: DemoChatOptions,
): Promise<DemoChatSummary> {
  const { app } = deps;
  const { projectId, seed } = options;
  const id = (key: string) => stableUuid(`${seed}:chat:${projectId}:${key}`);
  const summary: DemoChatSummary = { messages: 0, attachments: 0, chats: [], photoId: null };

  async function call<T>(
    token: string,
    surface: "admin" | "mobile",
    method: "GET" | "POST" | "PUT",
    path: string,
    payload?: object,
  ): Promise<{ status: number; body: T }> {
    const res = await app.inject({
      method,
      url: `${surface === "admin" ? ADMIN : MOBILE}${path}`,
      headers: { authorization: `Bearer ${token}`, "x-app-version": APP_VERSION },
      ...(payload === undefined ? {} : { payload }),
    });
    return { status: res.statusCode, body: res.json() as T };
  }

  async function ok<T>(
    token: string,
    surface: "admin" | "mobile",
    method: "GET" | "POST" | "PUT",
    path: string,
    payload?: object,
  ): Promise<T> {
    const res = await call<T>(token, surface, method, path, payload);
    if (res.status >= 300) {
      throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(res.body)}`);
    }
    return res.body;
  }

  const base = `/projects/${projectId}`;
  const office = await deps.token(options.adminEmail, "admin");
  const listed = await call<{ chats: ChatRow[]; code?: string }>(
    office,
    "admin",
    "GET",
    `${base}/chats`,
  );
  if (listed.status === 403) {
    throw new DemoChatError(
      "the messenger is off in this project: the Project admin turns it on in Settings → Messenger",
    );
  }
  if (listed.status !== 200) {
    throw new Error(`GET chats: ${listed.status} ${JSON.stringify(listed.body)}`);
  }
  const people = (await ok<Person[]>(office, "admin", "GET", `${base}/users?status=active`)).filter(
    (p) => p.deactivated_at === null,
  );
  const wanted = options.supervisorEmail?.toLowerCase();
  const supervisor = people.find(
    (s) =>
      s.role === "supervisor" &&
      (wanted === undefined || s.email.toLowerCase() === wanted) &&
      people.some((w) => w.role === "field_worker" && w.supervisor_id === s.id),
  );
  if (!supervisor) {
    throw new DemoChatError(
      wanted === undefined
        ? "no supervisor with field workers in this project"
        : `${wanted} is not a supervisor with field workers in this project`,
    );
  }
  const team = people.filter((w) => w.role === "field_worker" && w.supervisor_id === supervisor.id);
  const [first, second] = team as [Person, Person | undefined];

  /**
   * Sends one message; returns its id. A message of this id that is already there with another
   * body (the card of a task chosen again after the task was closed) — 409 `conflict` — stays as
   * it is: a rerun changes nothing.
   */
  async function send(
    token: string,
    surface: "admin" | "mobile",
    chatId: string,
    key: string,
    body: Record<string, unknown>,
  ): Promise<string> {
    const messageId = id(key);
    const path = `${base}/chats/${chatId}/messages/${messageId}`;
    const res = await call<{ code?: string }>(token, surface, "PUT", path, body);
    if (res.status === 409 && res.body.code === "conflict") return messageId;
    if (res.status >= 300) {
      throw new Error(`PUT ${path}: ${res.status} ${JSON.stringify(res.body)}`);
    }
    summary.messages++;
    return messageId;
  }

  async function read(token: string, surface: "admin" | "mobile", chatId: string) {
    const chat = await ok<{ last_seq: number }>(token, surface, "GET", `${base}/chats/${chatId}`);
    await ok(token, surface, "POST", `${base}/chats/${chatId}/read`, { seq: chat.last_seq });
  }

  // 1. «Announcements»: the office with the planogram as a PDF (C-3).
  const announcements = listed.body.chats.find((c) => c.kind === "announcements");
  if (announcements) {
    const pdf = id("announcements:pdf");
    await ok(office, "admin", "PUT", `${base}/chats/${announcements.id}/attachments/${pdf}`, {
      content_type: "application/pdf",
      file_name: "planogram-week-44.pdf",
      content_base64: PLANOGRAM_PDF.toString("base64"),
    });
    summary.attachments++;
    await send(office, "admin", announcements.id, "announcements:1", {
      text: "New planogram for juices from Monday: please check the shelf against the PDF on your next visit.",
      attachment_ids: [pdf],
    });
    summary.chats.push("announcements");
  }

  // 2. The team chat of the supervisor: a task card, an answer with a quote and a photo (C-1).
  const lead = await deps.token(supervisor.email, "mobile");
  const leadChats = await ok<{ chats: ChatRow[] }>(lead, "mobile", "GET", `${base}/chats`);
  const teamChat = leadChats.chats.find((c) => c.kind === "team");
  if (teamChat) {
    const tasks = await ok<{ tasks: { id: string }[] }>(
      office,
      "admin",
      "GET",
      `${base}/tasks?status=open&assignee_id=${first.id}&limit=1`,
    );
    const task = tasks.tasks[0];
    const morning = await send(lead, "mobile", teamChat.id, "team:1", {
      text: task
        ? `Good morning, team! ${first.name.split(" ")[0]}, please do this task today.`
        : "Good morning, team! Photos of the juice shelf after each visit, please.",
      ...(task ? { entity: { kind: "task", id: task.id } } : {}),
    });
    const worker = await deps.token(first.email, "mobile");
    const attachmentIds: string[] = [];
    if (deps.upload) {
      const photo = id("team:photo");
      const link = await ok<{
        uploaded: boolean;
        url?: string;
        headers?: Record<string, string>;
      }>(worker, "mobile", "POST", `${base}/chats/${teamChat.id}/attachments/${photo}/upload-url`, {
        content_type: "image/jpeg",
        size_bytes: deps.photo.length,
        file_name: "shelf.jpg",
      });
      if (!link.uploaded && link.url) await deps.upload(link.url, link.headers ?? {}, deps.photo);
      await ok(
        worker,
        "mobile",
        "POST",
        `${base}/chats/${teamChat.id}/attachments/${photo}/complete`,
      );
      attachmentIds.push(photo);
      summary.attachments++;
      summary.photoId = photo;
    }
    await send(worker, "mobile", teamChat.id, "team:2", {
      text: "Done: the new display is up, see the photo.",
      reply_to_id: morning,
      ...(attachmentIds.length > 0 ? { attachment_ids: attachmentIds } : {}),
    });
    if (second) {
      const other = await deps.token(second.email, "mobile");
      await send(other, "mobile", teamChat.id, "team:3", {
        text: "I will be at Sosedi after lunch, the same display there.",
      });
      await read(other, "mobile", teamChat.id);
    }
    await read(lead, "mobile", teamChat.id);
    summary.chats.push("team");
  }
  const fieldWorker = await deps.token(first.email, "mobile");
  // 3. A direct chat of the field worker with the office: there with the team chat turned off too.
  const admin = people.find((p) => p.email.toLowerCase() === options.adminEmail.toLowerCase());
  if (admin) {
    const direct = await ok<{ id: string }>(fieldWorker, "mobile", "POST", `${base}/direct-chats`, {
      user_id: admin.id,
    });
    await send(fieldWorker, "mobile", direct.id, "direct:1", {
      text: "Hello! The shelf tags at Corner Shop show old prices. Should I replace them?",
    });
    await send(office, "admin", direct.id, "direct:2", {
      text: "Yes, please: new tags are in the box at the store. Thank you!",
    });
    await read(fieldWorker, "mobile", direct.id);
    summary.chats.push("direct");
  }
  deps.log(`demo chats: ${summary.messages} messages in ${summary.chats.join(", ")}`);
  return summary;
}
