// The messenger WebSocket of the admin (task M.8, ADR-0103, ADR-0108): one connection per open
// project. Events carry only ids and numbers; the screens read the chats and messages over REST
// (the source of truth), so a lost event or a reconnect costs one more read, never a wrong screen.
import {
  type ChatChangedEvent,
  type ChatReadEvent,
  type MessageCreatedEvent,
  type MessageDeletedEvent,
  type ServerFrame,
  serverFrameSchema,
} from "@sfa/config";

export type RealtimeEvent =
  | MessageCreatedEvent
  | MessageDeletedEvent
  | ChatReadEvent
  | ChatChangedEvent;

/** The part of the browser's WebSocket this client uses (a fake in tests). */
export interface SocketLike {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  send(data: string): void;
  close(code?: number): void;
}

export interface RealtimeOptions {
  /** `wss://…/api/admin/v1/realtime`, see `realtimeUrl`. */
  url: string;
  projectId: string;
  /** A valid access token, renewed first when `renew`; `undefined` — signed out. */
  token: (renew: boolean) => Promise<string | undefined>;
  /** Signed in (again): read over REST what may have been missed. */
  onReady: () => void;
  onEvent: (event: RealtimeEvent) => void;
  /** The server refused the user or the project (4403, 4404): no reconnect until the page asks. */
  onRefused?: () => void;
  createSocket?: (url: string) => SocketLike;
}

/** Close codes of the server (`CloseReason` of contracts/chat-realtime.schema.json). */
export const CLOSE = {
  unauthorized: 4401,
  notAllowed: 4403,
  notFound: 4404,
  restart: 1012,
  tooBig: 1009,
  abnormal: 1006,
} as const;

/** The app asks for a `pong` this often: a browser does not see the protocol pings. */
export const PING_MS = 25_000;
/** No `pong` this long after a `ping` — the connection is dead: close and connect again. */
export const PONG_TIMEOUT_MS = 10_000;
/** The token is renewed on the open connection this long before it expires. */
export const RENEW_BEFORE_MS = 60_000;
/** Pauses between attempts after a failure: 1 s, 2 s, 4 s … up to 30 s. */
export const BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000] as const;
/** After 1012 (the server lost its event feed) everyone reconnects: spread over this window. */
export const RESTART_SPREAD_MS = 2_000;

/** The WebSocket address of the admin API at `baseUrl` ("" — the page's own origin). */
export function realtimeUrl(baseUrl: string, pageOrigin: string): string {
  const url = new URL("/api/admin/v1/realtime", baseUrl || pageOrigin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}

const EVENTS = new Set(["message.created", "message.deleted", "chat.read", "chat.changed"]);

/** A frame of the server, or `undefined` for anything else (an unknown `type` is skipped). */
export function parseFrame(data: unknown): ServerFrame | undefined {
  if (typeof data !== "string") return undefined;
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return undefined;
  }
  const parsed = serverFrameSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export class ChatRealtime {
  readonly #options: RealtimeOptions;
  #socket: SocketLike | undefined;
  #stopped = false;
  #failures = 0;
  #renewNext = false;
  #authorized = false;
  #timers: ReturnType<typeof setTimeout>[] = [];
  #ping: ReturnType<typeof setInterval> | undefined;
  #pong: ReturnType<typeof setTimeout> | undefined;

  constructor(options: RealtimeOptions) {
    this.#options = options;
  }

  start(): void {
    void this.#connect();
  }

  /** Closes for good (the page left the project or signed out). */
  stop(): void {
    this.#stopped = true;
    this.#clearTimers();
    const socket = this.#socket;
    this.#socket = undefined;
    if (socket) {
      socket.onclose = null;
      socket.close(1000);
    }
  }

  async #connect(): Promise<void> {
    if (this.#stopped) return;
    const renew = this.#renewNext;
    this.#renewNext = false;
    let token: string | undefined;
    try {
      token = await this.#options.token(renew);
    } catch {
      // The API is out of reach: try again later.
      this.#retry(this.#backoff());
      return;
    }
    if (this.#stopped) return;
    if (!token) {
      this.#stopped = true;
      return;
    }
    const create = this.#options.createSocket ?? ((url) => new WebSocket(url) as SocketLike);
    const socket = create(this.#options.url);
    this.#socket = socket;
    this.#authorized = false;
    socket.onopen = () => this.#send({ type: "auth", token, project_id: this.#options.projectId });
    socket.onmessage = (event) => this.#receive(event.data);
    socket.onclose = (event) => this.#closed(event.code);
  }

  #send(frame: object): void {
    this.#socket?.send(JSON.stringify(frame));
  }

  #receive(data: unknown): void {
    const frame = parseFrame(data);
    if (!frame) return;
    if (frame.type === "ready") {
      this.#failures = 0;
      this.#keepAlive();
      this.#scheduleRenewal(frame.expires_at);
      // A renewed token on the same connection: nothing was missed.
      if (!this.#authorized) this.#options.onReady();
      this.#authorized = true;
    } else if (frame.type === "pong") {
      clearTimeout(this.#pong);
      this.#pong = undefined;
    } else if (EVENTS.has(frame.type)) {
      this.#options.onEvent(frame as RealtimeEvent);
    }
  }

  #keepAlive(): void {
    clearInterval(this.#ping);
    this.#ping = setInterval(() => {
      if (this.#pong) return;
      this.#send({ type: "ping" });
      this.#pong = setTimeout(() => this.#dropSilent(), PONG_TIMEOUT_MS);
    }, PING_MS);
  }

  /** A new `auth` on the same connection before the token expires keeps it open (ADR-0103 п. 2). */
  #scheduleRenewal(expiresAt: string): void {
    const wait = Math.max(Date.parse(expiresAt) - Date.now() - RENEW_BEFORE_MS, 5_000);
    this.#timers.push(
      setTimeout(async () => {
        const socket = this.#socket;
        const token = await this.#options.token(true).catch(() => undefined);
        // Not renewed: the server closes with 4401 at expiry and the client connects again.
        if (token && socket === this.#socket)
          this.#send({ type: "auth", token, project_id: this.#options.projectId });
      }, wait),
    );
  }

  /**
   * No `pong`: a half-open connection may take minutes to report `close`, so the client lets it go
   * and connects again at once.
   */
  #dropSilent(): void {
    const socket = this.#socket;
    if (socket) {
      socket.onclose = null;
      socket.onmessage = null;
      socket.close();
    }
    this.#closed(CLOSE.abnormal);
  }

  #closed(code: number): void {
    this.#socket = undefined;
    this.#clearTimers();
    if (this.#stopped) return;
    if (code === CLOSE.notAllowed || code === CLOSE.notFound) {
      // Messenger off, the role or the membership gone: reconnecting would be refused again.
      this.#stopped = true;
      this.#options.onRefused?.();
      return;
    }
    if (code === CLOSE.restart) {
      this.#retry(Math.random() * RESTART_SPREAD_MS);
      return;
    }
    if (code === CLOSE.unauthorized) this.#renewNext = true;
    this.#retry(this.#backoff());
  }

  #backoff(): number {
    const wait = BACKOFF_MS[Math.min(this.#failures, BACKOFF_MS.length - 1)] ?? 30_000;
    this.#failures += 1;
    return wait;
  }

  #retry(wait: number): void {
    this.#timers.push(setTimeout(() => void this.#connect(), wait));
  }

  #clearTimers(): void {
    for (const timer of this.#timers) clearTimeout(timer);
    this.#timers = [];
    clearInterval(this.#ping);
    clearTimeout(this.#pong);
    this.#ping = undefined;
    this.#pong = undefined;
  }
}
