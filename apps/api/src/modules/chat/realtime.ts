// The WebSocket of the messenger (task M.4, ADR-0100 п. 5, ADR-0103): `GET …/realtime` of both
// apps. The token comes in the first frame, not in the address, so it stays out of proxy logs.
// Every instance of the API listens to the events of all (`LISTEN chat_event`, events.ts) and
// checks for each event and each of its connections whether the person takes part now: the switch
// of the project, the membership in the project and in the chat. The REST routes stay the source
// of truth: an event names what changed, the app reads it.
import { AsyncResource } from "node:async_hooks";
import type { WebSocket } from "@fastify/websocket";
import { clientFrameSchema, type ServerFrame } from "@sfa/config";
import type { AppDatabase, Listener } from "@sfa/db";
import type { FastifyBaseLogger } from "fastify";
import { APP_ROLES, type Auth, type MembershipRole } from "../auth/index.ts";
import type { OrgStructure, ProjectSettings } from "../projects/index.ts";
import { CHAT_CHANNEL, type ChatNotice, readNotice } from "./events.ts";
import { currentMembers, findChat } from "./repository.ts";
import { Org, shown, takesPart } from "./rules.ts";
import type { App, ChatService, Failure } from "./service.ts";

/** Close codes by reason (`CloseReason` of contracts/chat-realtime.schema.json). */
export const CLOSE_CODES = {
  bad_message: 4400,
  unauthorized: 4401,
  token_expired: 4401,
  not_allowed: 4403,
  messenger_disabled: 4403,
  not_found: 4404,
  auth_timeout: 4408,
  restart: 1012,
} as const;

export type CloseReason = keyof typeof CLOSE_CODES;

export interface RealtimeOptions {
  /** Protocol ping and the check of the token's expiry, every so many ms (30 s). */
  heartbeatMs?: number | undefined;
  /** The expiry is checked this often (the heartbeat by default); tests check it sooner. */
  expiryCheckMs?: number | undefined;
  /** The `auth` frame must come within so many ms of opening (10 s). */
  authTimeoutMs?: number | undefined;
  /** Clock of the token's expiry; tests move it. */
  now?: (() => Date) | undefined;
}

export interface RealtimeDeps {
  appDb: AppDatabase;
  auth: Pick<Auth, "socketUser">;
  service: Pick<ChatService, "realtime">;
  org: Pick<OrgStructure, "members">;
  settings: Pick<ProjectSettings, "messenger">;
}

/** A frame of the app: 16 KB is plenty for a token and a project. */
export const MAX_FRAME_BYTES = 16 * 1024;

interface Connection {
  socket: WebSocket;
  app: App;
  tenantId: string;
  projectId: string;
  userId: string;
  expiresAt: Date;
  /** A pong came since the last ping. */
  alive: boolean;
}

const refusal: Partial<Record<Failure, CloseReason>> = {
  not_found: "not_found",
  messenger_disabled: "messenger_disabled",
};

function send(socket: WebSocket, frame: ServerFrame | string): void {
  if (socket.readyState !== socket.OPEN) return;
  socket.send(typeof frame === "string" ? frame : JSON.stringify(frame));
}

/** The connections of this instance and the delivery of events to them. */
export class RealtimeHub {
  private readonly deps: RealtimeDeps;
  private readonly heartbeatMs: number;
  private readonly expiryCheckMs: number;
  /** When the last protocol ping went out (the clock of the process, not the token's). */
  private pingedAt = Date.now();
  private readonly authTimeoutMs: number;
  private readonly now: () => Date;
  private readonly byProject = new Map<string, Set<Connection>>();
  private listener: Promise<Listener> | undefined;
  private heartbeat: NodeJS.Timeout | undefined;
  /** Events are delivered one after another, in the order of their commits. */
  private queue: Promise<void> = Promise.resolve();
  private closed = false;
  /**
   * Made outside any request: the feed of events and deliveries run in it, so the access log
   * (ADR-0085) never takes them for a request of whoever opened the connection first.
   */
  private readonly root = new AsyncResource("chat.realtime");
  log: FastifyBaseLogger | undefined;
  /** Connections by socket: one closed by the server leaves at once, not at the end of the handshake. */
  private readonly bySocket = new WeakMap<WebSocket, Connection>();

  constructor(deps: RealtimeDeps, options: RealtimeOptions = {}) {
    this.deps = deps;
    this.heartbeatMs = options.heartbeatMs ?? 30_000;
    this.expiryCheckMs = options.expiryCheckMs ?? this.heartbeatMs;
    this.authTimeoutMs = options.authTimeoutMs ?? 10_000;
    this.now = options.now ?? (() => new Date());
  }

  /** Connections open now, for tests and logs. */
  get size(): number {
    let n = 0;
    for (const set of this.byProject.values()) {
      for (const conn of set) if (conn.socket.readyState === conn.socket.OPEN) n++;
    }
    return n;
  }

  private end(socket: WebSocket, reason: CloseReason): void {
    const conn = this.bySocket.get(socket);
    if (conn) this.detach(conn);
    if (socket.readyState === socket.OPEN || socket.readyState === socket.CONNECTING) {
      socket.close(CLOSE_CODES[reason], reason);
    }
  }

  /** Serves one socket: the `auth` frame first, then `ping` or a new `auth` before expiry. */
  serve(socket: WebSocket, app: App): void {
    let conn: Connection | undefined;
    let frames: Promise<void> = Promise.resolve();
    const timer = setTimeout(() => this.end(socket, "auth_timeout"), this.authTimeoutMs);
    socket.on("message", (data, isBinary) => {
      frames = frames
        .then(async () => {
          conn = await this.frame(socket, app, conn, isBinary ? undefined : data.toString());
          if (conn) clearTimeout(timer);
        })
        .catch((err: unknown) => {
          this.log?.error({ err }, "chat.realtime: frame failed");
          this.end(socket, "restart");
        });
    });
    socket.on("pong", () => {
      if (conn) conn.alive = true;
    });
    socket.on("close", () => {
      clearTimeout(timer);
      if (conn) this.detach(conn);
    });
    socket.on("error", (err) => this.log?.info({ err }, "chat.realtime: socket error"));
  }

  /** One frame of the app; the connection once it is signed in. */
  private async frame(
    socket: WebSocket,
    app: App,
    conn: Connection | undefined,
    text: string | undefined,
  ): Promise<Connection | undefined> {
    let json: unknown;
    try {
      json = text === undefined ? undefined : JSON.parse(text);
    } catch {
      json = undefined;
    }
    const parsed = clientFrameSchema.safeParse(json);
    if (!parsed.success) {
      this.end(socket, "bad_message");
      return conn;
    }
    const frame = parsed.data;
    if (frame.type === "ping") {
      if (conn) send(socket, { type: "pong" });
      else this.end(socket, "bad_message");
      return conn;
    }
    const verified = await this.deps.auth.socketUser(frame.token, app);
    if (!verified) {
      this.end(socket, conn ? "token_expired" : "unauthorized");
      return conn;
    }
    const projectId = frame.project_id.toLowerCase();
    // A new token keeps the connection of the same person and project only.
    if (conn && (conn.userId !== verified.user.id || conn.projectId !== projectId)) {
      this.end(socket, "bad_message");
      return conn;
    }
    const actor = await this.deps.service.realtime(verified.user, projectId, app);
    if (!actor.ok) {
      this.end(socket, refusal[actor.reason] ?? "not_allowed");
      return conn;
    }
    if (socket.readyState !== socket.OPEN) return conn;
    if (conn) {
      conn.expiresAt = verified.expiresAt;
    } else {
      // Listening before `ready`: whatever the app reads after it, no later event is lost.
      await this.listen();
      if (socket.readyState !== socket.OPEN) return undefined;
      conn = {
        socket,
        app,
        tenantId: actor.value.tenantId,
        projectId,
        userId: actor.value.userId,
        expiresAt: verified.expiresAt,
        alive: true,
      };
      this.attach(conn);
    }
    send(socket, {
      type: "ready",
      user_id: conn.userId,
      expires_at: conn.expiresAt.toISOString(),
    });
    return conn;
  }

  private attach(conn: Connection): void {
    if (this.closed) {
      this.end(conn.socket, "restart");
      return;
    }
    this.bySocket.set(conn.socket, conn);
    const set = this.byProject.get(conn.projectId) ?? new Set();
    set.add(conn);
    this.byProject.set(conn.projectId, set);
    this.heartbeat ??= setInterval(() => this.beat(), this.expiryCheckMs);
  }

  private detach(conn: Connection): void {
    this.bySocket.delete(conn.socket);
    const set = this.byProject.get(conn.projectId);
    set?.delete(conn);
    if (set?.size === 0) this.byProject.delete(conn.projectId);
    if (this.byProject.size === 0 && this.heartbeat) {
      clearInterval(this.heartbeat);
      this.heartbeat = undefined;
    }
  }

  /** Expired tokens close; a connection without a pong since the last ping is dropped. */
  private beat(): void {
    const now = this.now().getTime();
    const ping = Date.now() - this.pingedAt >= this.heartbeatMs;
    if (ping) this.pingedAt = Date.now();
    for (const set of this.byProject.values()) {
      for (const conn of set) {
        if (conn.socket.readyState !== conn.socket.OPEN) {
          // Closing: the handshake may take long; nothing goes to it meanwhile.
          this.detach(conn);
        } else if (conn.expiresAt.getTime() <= now) {
          this.end(conn.socket, "token_expired");
        } else if (!ping) {
          // Between pings only the expiry is checked.
        } else if (!conn.alive) {
          this.detach(conn);
          conn.socket.terminate();
        } else {
          conn.alive = false;
          conn.socket.ping();
        }
      }
    }
  }

  /** `LISTEN` once per instance, from the first connection on. */
  private listen(): Promise<Listener> {
    // Stopping: no new feed, the pool is about to end.
    if (this.closed) return Promise.reject(new Error("chat.realtime: closed"));
    this.listener ??= this.root.runInAsyncScope(() =>
      this.deps.appDb
        .listen(CHAT_CHANNEL, {
          onNotify: (payload) => this.root.runInAsyncScope(() => this.enqueue(payload)),
          onError: (err) => this.lost(err),
        })
        .catch((err: unknown) => {
          this.listener = undefined;
          throw err;
        }),
    );
    return this.listener;
  }

  /**
   * The feed is gone: events meanwhile are lost, so every app connects again and reads what it
   * missed. The next connection listens again.
   */
  private lost(err: Error): void {
    this.listener = undefined;
    this.log?.warn({ err }, "chat.realtime: LISTEN connection lost, connections restart");
    for (const set of this.byProject.values()) {
      for (const conn of set) this.end(conn.socket, "restart");
    }
  }

  private enqueue(payload: string): void {
    const notice = readNotice(payload);
    if (!notice) {
      this.log?.warn("chat.realtime: a notification of another shape skipped");
      return;
    }
    this.queue = this.queue
      .then(() => this.deliver(notice))
      .catch((err: unknown) => {
        // A lost event is caught up over REST on the next connection; the app does not hang on it.
        this.log?.error(
          { err, chat_id: notice.event.chat_id, project_id: notice.project },
          "chat.realtime: delivery failed",
        );
      });
  }

  /** To the connections of the project whose person takes part in the chat now, if it is shown. */
  private async deliver(notice: ChatNotice): Promise<void> {
    if (!this.byProject.get(notice.project)?.size) return;
    const recipients = await this.deps.appDb.withContext(
      { tenantId: notice.tenant, projectId: notice.project },
      async (tx) => {
        const settings = await this.deps.settings.messenger(tx, notice.project);
        if (!settings?.enabled) return new Map<string, MembershipRole>();
        // A team chat or «Announcements» turned off delivers nothing (ADR-0110).
        if (!settings.teamChats || !settings.announcements) {
          const chat = await findChat(tx, notice.event.chat_id);
          if (chat && !shown(settings, chat.kind)) return new Map<string, MembershipRole>();
        }
        const org = new Org(await this.deps.org.members(tx, notice.project));
        const ids = new Set(notice.users);
        if (notice.members) {
          for (const m of await currentMembers(tx, notice.event.chat_id)) ids.add(m.userId);
        }
        const roles = new Map<string, MembershipRole>();
        for (const id of ids) {
          const p = org.get(id);
          if (takesPart(p) && !p.deactivated) roles.set(id, p.role);
        }
        return roles;
      },
      { accessMode: "read only" },
    );
    if (recipients.size === 0) return;
    const frame = JSON.stringify(notice.event);
    for (const conn of this.byProject.get(notice.project) ?? []) {
      // The role still opens this app: a supervisor made a field worker leaves the admin app.
      const role = recipients.get(conn.userId);
      if (role && APP_ROLES[conn.app].includes(role)) send(conn.socket, frame);
    }
  }

  /** Stops the heartbeat and the feed (the server closes the sockets itself). */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = undefined;
    const listener = this.listener;
    this.listener = undefined;
    await listener?.then((l) => l.close()).catch(() => undefined);
  }
}
