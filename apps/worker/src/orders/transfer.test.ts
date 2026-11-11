// Hand-over of orders to the webhook (task O.8, scenario O-10, ADR-0134): the signature, the
// statuses and the schedule of retries, the secret, «the attempt never changes the order», the
// isolation of projects, and the queue end to end with Valkey.
import { createHmac, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { type AddressInfo, createServer as createNetServer } from "node:net";
import { orderWebhookSchema } from "@sfa/config";
import { createAppDatabase, sealSecret, sql } from "@sfa/db";
import pino from "pino";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  addOrder,
  addOrderDirectories,
  createWorld,
  migratedDatabase,
  type OrderWorld,
  query,
  type World,
} from "../../test/db.ts";
import { startValkey, type Valkey } from "../../test/storage.ts";
import { noneConnector } from "./connector.ts";
import { createTransferQueue, startTransferDispatcher, startTransferWorker } from "./queue.ts";
import { resealSecrets, runReseal } from "./reseal.ts";
import {
  ATTEMPTS_USED_UP,
  INTERNAL_ERROR,
  MAX_ATTEMPTS,
  RETRY_DELAYS_MINUTES,
  runTransfer,
  type TransferDeps,
  type TransferJob,
} from "./transfer.ts";
import { createWebhookConnector, isSpecialAddress, signature } from "./webhook.ts";

const db = await migratedDatabase();
const app = createAppDatabase({ connectionString: db.appUrl, max: 4 });
const SECRET = "whsec_test-secret-of-project";
const key = randomBytes(32);
const keys = { current: key };

interface Received {
  headers: IncomingMessage["headers"];
  body: string;
}
/** The receiver: answers each request with the next of `script`, then 200. */
const received: Received[] = [];
let script: ((res: ServerResponse) => void)[] = [];
let server: Server;
let receiverUrl: string;

let w: World;
let d: OrderWorld;
let other: World;
let otherDirs: OrderWorld;
let number = 0;

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      received.push({ headers: req.headers, body: Buffer.concat(chunks).toString("utf8") });
      const next = script.shift();
      if (next) next(res);
      else res.writeHead(200).end("ok");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  receiverUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
  w = await createWorld(db.ownerUrl, "Orders");
  d = await addOrderDirectories(db.ownerUrl, w);
  other = await createWorld(db.ownerUrl, "Other");
  otherDirs = await addOrderDirectories(db.ownerUrl, other);
  await setConnector(w, { kind: "webhook", url: receiverUrl });
  await setConnector(other, { kind: "webhook", url: receiverUrl });
});
afterAll(async () => {
  await app.close();
  await new Promise((resolve) => server.close(resolve));
});

async function setConnector(world: World, c: { kind: "none" | "webhook"; url: string | null }) {
  const box = sealSecret(keys, world.ctx, SECRET);
  await query(
    db.ownerUrl,
    `INSERT INTO order_connector (tenant_id, project_id, kind, webhook_url, secret_key_id,
                                  secret_nonce, secret_ciphertext, secret_prefix,
                                  secret_created_at, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'whsec_test', now(), $8)
     ON CONFLICT (project_id) DO UPDATE SET kind = EXCLUDED.kind, webhook_url = EXCLUDED.webhook_url,
       secret_key_id = EXCLUDED.secret_key_id, secret_nonce = EXCLUDED.secret_nonce,
       secret_ciphertext = EXCLUDED.secret_ciphertext`,
    [world.tenant, world.project, c.kind, c.url, box.keyId, box.nonce, box.ciphertext, world.admin],
  );
}

const deps = (over: Partial<TransferDeps> = {}): TransferDeps => ({
  db: app,
  keys,
  connector: (s) => createWebhookConnector({ url: s.url, secret: s.secret, allowPrivate: true }),
  ...over,
});

interface TransferRow {
  transfer_status: string | null;
  transfer_attempts: number;
  transfer_error: string | null;
  transferred_at: Date | null;
  next_in_s: number | null;
  due_us: string | null;
}
const transferOf = async (id: string) =>
  (
    await query<TransferRow>(
      db.ownerUrl,
      `SELECT transfer_status, transfer_attempts, transfer_error, transferred_at,
              round(extract(epoch FROM transfer_next_at - now()))::int AS next_in_s,
              (extract(epoch FROM transfer_next_at) * 1000000)::bigint::text AS due_us
         FROM sales_order WHERE id = $1`,
      [id],
    )
  )[0] as TransferRow;

/** The job the dispatcher would make for the order now; makes it due first. */
async function dueJob(world: World, id: string): Promise<TransferJob> {
  await query(db.ownerUrl, `UPDATE sales_order SET transfer_next_at = now() WHERE id = $1`, [id]);
  const t = await transferOf(id);
  return { tenantId: world.tenant, projectId: world.project, orderId: id, dueUs: t.due_us ?? "" };
}

const newOrder = (world = w, dirs = d) => addOrder(db.ownerUrl, world, dirs, ++number);

describe("webhook request", () => {
  test("signed with HMAC-SHA256 of the body; the body is the contract with the UUID of the order", async () => {
    received.length = 0;
    const id = await newOrder();
    const result = await runTransfer(deps(), await dueJob(w, id));
    expect(result).toEqual({ outcome: "sent", attempt: 1 });
    const [req] = received;
    if (!req) throw new Error("nothing received");
    const expected = createHmac("sha256", SECRET).update(req.body).digest("hex");
    expect(req.headers["x-sfa-signature"]).toBe(`sha256=${expected}`);
    expect(req.headers["x-sfa-event"]).toBe("order.accepted");
    expect(req.headers["x-sfa-order-id"]).toBe(id);
    expect(req.headers["x-sfa-delivery-attempt"]).toBe("1");
    expect(req.headers["content-type"]).toBe("application/json");
    const body = JSON.parse(req.body);
    expect(orderWebhookSchema.safeParse(body).success).toBe(true);
    expect(body.order).toMatchObject({
      id,
      number,
      project_id: w.project,
      user: { id: w.worker, name: "Worker Orders" },
      outlet: { id: w.outlet, external_code: "O1", name: "Shop O1" },
      contract: { id: d.contract, external_code: "C1" },
      counterparty: { id: d.counterparty, external_code: "K1", name: "Shop Ltd" },
      warehouse: { external_code: "W1" },
      price_list: { external_code: "PL1" },
      delivery_date: "2026-11-12",
      total_sum: "300.0000",
      lines: [
        {
          position: 0,
          product: { id: w.products[0], external_code: "P1" },
          quantity: 3,
          sum: "300.0000",
          vat_rate: "22.00",
        },
      ],
    });
    expect(JSON.stringify(body)).not.toContain(SECRET);
    expect(await transferOf(id)).toMatchObject({
      transfer_status: "sent",
      transfer_attempts: 1,
      transfer_error: null,
      next_in_s: null,
    });
  });

  test("signature() is the hex HMAC of the bytes", () => {
    expect(signature("k", "body")).toBe(
      `sha256=${createHmac("sha256", "k").update("body").digest("hex")}`,
    );
  });
});

describe("O-10: statuses and retries", () => {
  test("500 — «failed» with the text and a retry by the schedule; then 200 — «sent»", async () => {
    received.length = 0;
    const id = await newOrder();
    script = [(res) => res.writeHead(500).end("Internal\nerror of ERP")];
    const first = await runTransfer(deps(), await dueJob(w, id));
    expect(first).toEqual({
      outcome: "failed",
      attempt: 1,
      error: "HTTP 500: Internal error of ERP",
      retry: true,
    });
    const failed = await transferOf(id);
    expect(failed).toMatchObject({
      transfer_status: "failed",
      transfer_attempts: 1,
      transfer_error: "HTTP 500: Internal error of ERP",
    });
    expect(failed.next_in_s).toBe(RETRY_DELAYS_MINUTES[0] * 60);
    // Not due yet: the job of the old time does nothing.
    const stale = { tenantId: w.tenant, projectId: w.project, orderId: id, dueUs: "1" };
    expect(await runTransfer(deps(), stale)).toEqual({ outcome: "skipped" });
    const second = await runTransfer(deps(), await dueJob(w, id));
    expect(second).toEqual({ outcome: "sent", attempt: 2 });
    expect(await transferOf(id)).toMatchObject({
      transfer_status: "sent",
      transfer_attempts: 2,
      transfer_error: null,
      next_in_s: null,
    });
    expect(received.map((r) => r.headers["x-sfa-order-id"])).toEqual([id, id]);
    expect(received.map((r) => r.headers["x-sfa-delivery-attempt"])).toEqual(["1", "2"]);
  });

  test("pauses grow and the last attempt is about 24 hours after the first; then no retry", async () => {
    const total = RETRY_DELAYS_MINUTES.reduce((a, b) => a + b, 0);
    expect(total).toBeLessThanOrEqual(24 * 60);
    expect(total).toBeGreaterThan(23 * 60);
    expect([...RETRY_DELAYS_MINUTES]).toEqual([...RETRY_DELAYS_MINUTES].sort((a, b) => a - b));
    const id = await newOrder();
    const delays: number[] = [];
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      script = [(res) => res.writeHead(503).end()];
      const r = await runTransfer(deps(), await dueJob(w, id));
      expect(r).toMatchObject({ outcome: "failed", attempt, retry: attempt < MAX_ATTEMPTS });
      delays.push((await transferOf(id)).next_in_s ?? -1);
    }
    expect(delays).toEqual([...RETRY_DELAYS_MINUTES.map((m) => m * 60), -1]);
    expect(await transferOf(id)).toMatchObject({
      transfer_status: "failed",
      transfer_attempts: MAX_ATTEMPTS,
      transfer_error: "HTTP 503",
      next_in_s: null,
    });
  });

  test("a timeout, a refused connection and a redirect are failures with their text", async () => {
    const id = await newOrder();
    const job = () => dueJob(w, id);
    script = [(res) => setTimeout(() => res.writeHead(200).end(), 500)];
    const slow = deps({
      connector: (s) =>
        createWebhookConnector({
          url: s.url,
          secret: s.secret,
          allowPrivate: true,
          timeoutMs: 100,
        }),
    });
    expect(await runTransfer(slow, await job())).toMatchObject({ error: "Timeout after 0 s" });
    script = [(res) => res.writeHead(302, { location: "http://elsewhere.example" }).end()];
    expect(await runTransfer(deps(), await job())).toMatchObject({
      error: "Redirect 302 is not followed",
    });
    const closed = deps({
      connector: (s) =>
        createWebhookConnector({
          url: "http://127.0.0.1:1/",
          secret: s.secret,
          allowPrivate: true,
        }),
    });
    expect(await runTransfer(closed, await job())).toMatchObject({
      error: "Connection failed: ECONNREFUSED",
    });
  });

  test("30 s is for the whole request: a receiver that trickles bytes is cut, a 2xx is not read", async () => {
    // Raw sockets: the status line comes a byte every 20 ms, so the socket is never idle.
    const trickle = createNetServer((socket) => {
      socket.on("error", () => {});
      const head = Buffer.from("HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\nok");
      let i = 0;
      const timer = setInterval(() => {
        if (socket.destroyed || i >= head.length) return clearInterval(timer);
        socket.write(head.subarray(i, ++i));
      }, 20);
      socket.on("close", () => clearInterval(timer));
    });
    await new Promise<void>((resolve) => trickle.listen(0, "127.0.0.1", resolve));
    const trickleUrl = `http://127.0.0.1:${(trickle.address() as AddressInfo).port}/hook`;
    const fast = (url: string) =>
      deps({
        connector: (s) =>
          createWebhookConnector({ url, secret: s.secret, allowPrivate: true, timeoutMs: 300 }),
      });
    try {
      const id = await newOrder();
      const started = Date.now();
      expect(await runTransfer(fast(trickleUrl), await dueJob(w, id))).toMatchObject({
        outcome: "failed",
        error: "Timeout after 0 s",
      });
      expect(Date.now() - started).toBeLessThan(2000);
    } finally {
      await new Promise((resolve) => trickle.close(resolve));
    }
    // Headers at once, then a body that never ends: a 2xx is sent by its status, a 500 by its
    // status and the start of its text.
    const id = await newOrder();
    script = [
      (res) => {
        res.writeHead(200, { "content-type": "text/plain" });
        res.write("accepted");
      },
    ];
    expect(await runTransfer(fast(receiverUrl), await dueJob(w, id))).toMatchObject({
      outcome: "sent",
    });
    // «sent», not «Timeout»: decided by the status before the 300 ms deadline.
    const other = await newOrder();
    script = [
      (res) => {
        res.writeHead(500, { "content-type": "text/plain" });
        res.write("busy");
      },
    ];
    const started500 = Date.now();
    expect(await runTransfer(fast(receiverUrl), await dueJob(w, other))).toMatchObject({
      outcome: "failed",
      error: "HTTP 500: busy",
    });
    expect(Date.now() - started500).toBeLessThan(2000);
  });

  test("a bug of ours after the claim is a failed attempt, not an order claimed for ever", async () => {
    const id = await newOrder();
    const broken = deps({
      connector: () => ({
        kind: "webhook",
        send: () => Promise.reject(new Error("webhook body does not match its contract")),
      }),
    });
    expect(await runTransfer(broken, await dueJob(w, id))).toMatchObject({
      outcome: "crashed",
      attempt: 1,
      retry: true,
    });
    expect(await transferOf(id)).toMatchObject({
      transfer_status: "failed",
      transfer_attempts: 1,
      transfer_error: INTERNAL_ERROR,
      next_in_s: RETRY_DELAYS_MINUTES[0] * 60,
    });
    // Leases of attempts that never wrote a result are claimed again: past the schedule — stop.
    await query(
      db.ownerUrl,
      `UPDATE sales_order SET transfer_status = 'pending', transfer_error = NULL, transfer_attempts = $2
        WHERE id = $1`,
      [id, MAX_ATTEMPTS],
    );
    expect(await runTransfer(broken, await dueJob(w, id))).toMatchObject({
      outcome: "failed",
      retry: false,
      error: ATTEMPTS_USED_UP,
    });
    expect(await transferOf(id)).toMatchObject({
      transfer_status: "failed",
      transfer_attempts: MAX_ATTEMPTS + 1,
      transfer_error: ATTEMPTS_USED_UP,
      next_in_s: null,
    });
  });

  test("a long answer is cut so the text fits the order", async () => {
    const id = await newOrder();
    script = [(res) => res.writeHead(400).end("x".repeat(5000))];
    const r = await runTransfer(deps(), await dueJob(w, id));
    if (r.outcome !== "failed") throw new Error(r.outcome);
    expect(r.error.length).toBeLessThanOrEqual(500);
    expect((await transferOf(id)).transfer_error).toBe(r.error);
  });
});

describe("the attempt never changes the order", () => {
  test("content and change_seq stay; only transfer_* and updated_at move", async () => {
    const id = await newOrder();
    const content = async () =>
      (
        await query<{ row: Record<string, unknown> }>(
          db.ownerUrl,
          `SELECT to_jsonb(o) - 'updated_at' - 'transfer_status' - 'transfer_attempts'
                  - 'transfer_error' - 'transferred_at' - 'transfer_next_at' AS row
             FROM sales_order o WHERE id = $1`,
          [id],
        )
      )[0]?.row;
    const lines = () =>
      query(db.ownerUrl, `SELECT * FROM sales_order_line WHERE order_id = $1`, [id]);
    const before = { order: await content(), lines: await lines() };
    script = [(res) => res.writeHead(500).end(), (res) => res.writeHead(500).end()];
    await runTransfer(deps(), await dueJob(w, id));
    await runTransfer(deps(), await dueJob(w, id));
    await runTransfer(deps(), await dueJob(w, id));
    expect((await transferOf(id)).transfer_status).toBe("sent");
    expect({ order: await content(), lines: await lines() }).toEqual(before);
  });

  test("«Повторить» during an attempt wins: the attempt's result is not written", async () => {
    const id = await newOrder();
    const job = await dueJob(w, id);
    const retried = deps({
      connector: () => ({
        kind: "webhook",
        async send() {
          // What the retry of the API writes while the request is in flight.
          await query(
            db.ownerUrl,
            `UPDATE sales_order SET transfer_status = 'pending', transfer_error = NULL,
                    transfer_attempts = 0, transfer_next_at = now() + interval '1 second'
              WHERE id = $1`,
            [id],
          );
          return { ok: false, error: "HTTP 500" };
        },
      }),
    });
    expect(await runTransfer(retried, job)).toEqual({
      outcome: "superseded",
      attempt: 1,
      sent: false,
    });
    expect(await transferOf(id)).toMatchObject({
      transfer_status: "pending",
      transfer_attempts: 0,
      transfer_error: null,
    });
  });
});

describe("connector and secret", () => {
  test("connector «Нет» now: «failed» without a retry, nothing is sent", async () => {
    const world = await createWorld(db.ownerUrl, "Off");
    const dirs = await addOrderDirectories(db.ownerUrl, world);
    const id = await newOrder(world, dirs);
    received.length = 0;
    expect(await runTransfer(deps(), await dueJob(world, id))).toEqual({ outcome: "off" });
    expect(received).toEqual([]);
    expect(await transferOf(id)).toMatchObject({
      transfer_status: "failed",
      next_in_s: null,
      transfer_error: "The connector of the project is «None»: orders are not sent",
    });
    expect(await noneConnector.send({ body: {} as never, attempt: 1 })).toMatchObject({
      ok: false,
    });
  });

  test("a secret the keys do not open: a failed attempt with a retry, nothing is sent", async () => {
    const id = await newOrder();
    received.length = 0;
    const wrong = deps({ keys: { current: randomBytes(32) } });
    expect(await runTransfer(wrong, await dueJob(w, id))).toEqual({
      outcome: "unreadable",
      attempt: 1,
      retry: true,
    });
    expect(received).toEqual([]);
    expect((await transferOf(id)).transfer_error).toContain("cannot be decrypted");
  });

  test("the previous key opens the secret during a change; reseal moves it to the new key", async () => {
    const rotated = { current: randomBytes(32), previous: key };
    const id = await newOrder();
    expect(await runTransfer(deps({ keys: rotated }), await dueJob(w, id))).toMatchObject({
      outcome: "sent",
    });
    const summary = await resealSecrets(app, rotated);
    expect(summary.unreadable).toEqual([]);
    expect(summary.resealed).toBeGreaterThanOrEqual(2);
    expect((await resealSecrets(app, rotated)).resealed).toBe(0);
    const id2 = await newOrder();
    const onlyNew = deps({ keys: { current: rotated.current } });
    expect(await runTransfer(onlyNew, await dueJob(w, id2))).toMatchObject({ outcome: "sent" });
    // Back to the key of the other tests.
    await resealSecrets(app, { current: key, previous: rotated.current });
  });
});

describe("reseal-connector-secrets", () => {
  test("needs the key; prints counts only, never a secret", async () => {
    const lines: string[] = [];
    const out = (l: string) => lines.push(l);
    expect(await runReseal({ DATABASE_URL_APP: db.appUrl }, out)).toBe(2);
    expect(await runReseal({ CONNECTOR_SECRET_KEY: "short" }, out)).toBe(2);
    const env = { DATABASE_URL_APP: db.appUrl, CONNECTOR_SECRET_KEY: key.toString("base64") };
    expect(await runReseal(env, out)).toBe(0);
    const unknown = {
      DATABASE_URL_APP: db.appUrl,
      CONNECTOR_SECRET_KEY: randomBytes(32).toString("base64"),
    };
    expect(await runReseal(unknown, out)).toBe(1);
    expect(lines.slice(0, 5)).toEqual([
      "CONNECTOR_SECRET_KEY is not set",
      "DATABASE_URL_APP is not set",
      "CONNECTOR_SECRET_KEY must be 32 bytes in base64 (openssl rand -base64 32)",
      expect.stringMatching(/^resealed: 0, already current: \d+, unreadable: 0$/),
      expect.stringMatching(/^resealed: 0, already current: 0, unreadable: \d+$/),
    ]);
    expect(lines.slice(5).sort()).toEqual(
      [
        `unreadable secret in project ${w.project}`,
        `unreadable secret in project ${other.project}`,
      ].sort(),
    );
    expect(lines.join("\n")).not.toContain(SECRET);
  });
});

describe("isolation of projects", () => {
  test("a job under another project's context finds nothing and changes nothing", async () => {
    const id = await newOrder(other, otherDirs);
    const job = await dueJob(other, id);
    const wrong = { ...job, tenantId: w.tenant, projectId: w.project };
    expect(await runTransfer(deps(), wrong)).toEqual({ outcome: "skipped" });
    expect(await transferOf(id)).toMatchObject({
      transfer_status: "pending",
      transfer_attempts: 0,
    });
  });

  test("RLS shows the worker no connector and no order of another project", async () => {
    const rows = await app.withContext(w.ctx, async (tx) => ({
      connectors: (await tx.execute(sql`SELECT project_id FROM order_connector`)).rows.map(
        (r) => r.project_id,
      ),
      orders: (
        await tx.execute(sql`SELECT count(*)::int AS n FROM sales_order
                               WHERE project_id = ${other.project}`)
      ).rows,
    }));
    expect(rows.connectors).toEqual([w.project]);
    expect(rows.orders).toEqual([{ n: 0 }]);
  });
});

describe("guarded address", () => {
  test("special addresses are refused unless allowed", async () => {
    for (const a of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.0.1", "::1", "fd00::1"]) {
      expect(isSpecialAddress(a)).toBe(true);
    }
    expect(isSpecialAddress("::ffff:127.0.0.1")).toBe(true);
    // As `new URL` writes them, 6to4 and NAT64 with IPv4 inside.
    expect(isSpecialAddress(new URL("http://[::ffff:127.0.0.1]/").hostname.slice(1, -1))).toBe(
      true,
    );
    for (const a of ["::ffff:7f00:1", "2002:7f00:1::", "2002:a00:1::1", "64:ff9b:1::a00:1"]) {
      expect(isSpecialAddress(a)).toBe(true);
    }
    expect(isSpecialAddress("not an ip")).toBe(true);
    expect(isSpecialAddress("93.184.215.14")).toBe(false);
    expect(isSpecialAddress("2a00:1450:4001::1")).toBe(false);
    const id = await newOrder();
    received.length = 0;
    const guarded = deps({
      connector: (s) =>
        createWebhookConnector({ url: s.url, secret: s.secret, allowPrivate: false }),
    });
    expect(await runTransfer(guarded, await dueJob(w, id))).toMatchObject({
      outcome: "failed",
      error: "Address not allowed: 127.0.0.1 is a private or special address",
    });
    const named = deps({
      connector: (s) =>
        createWebhookConnector({
          url: s.url.replace("127.0.0.1", "localhost"),
          secret: s.secret,
          allowPrivate: false,
        }),
    });
    expect(await runTransfer(named, await dueJob(w, id))).toMatchObject({
      outcome: "failed",
      error: "Address not allowed: localhost resolves to a special address",
    });
    const mapped = deps({
      connector: (s) =>
        createWebhookConnector({
          url: s.url.replace("127.0.0.1", "[::ffff:7f00:1]"),
          secret: s.secret,
          allowPrivate: false,
        }),
    });
    expect(await runTransfer(mapped, await dueJob(w, id))).toMatchObject({
      outcome: "failed",
      error: "Address not allowed: ::ffff:7f00:1 is a private or special address",
    });
    const bad = deps({
      connector: (s) =>
        createWebhookConnector({ url: "ftp://x.example", secret: s.secret, allowPrivate: false }),
    });
    expect(await runTransfer(bad, await dueJob(w, id))).toMatchObject({
      error: "The webhook address must be http(s)",
    });
    expect(received).toEqual([]);
  });
});

describe("dispatcher", () => {
  test("a project with a long queue takes at most its share; the others are queued too", async () => {
    await query(db.ownerUrl, `UPDATE sales_order SET transfer_next_at = NULL`);
    const many = [await newOrder(), await newOrder(), await newOrder()];
    const lone = await newOrder(other, otherDirs);
    await query(
      db.ownerUrl,
      `UPDATE sales_order SET transfer_status = 'pending', transfer_next_at = now() - interval '1 minute'
        WHERE id = ANY($1)`,
      [many],
    );
    await query(
      db.ownerUrl,
      `UPDATE sales_order SET transfer_status = 'pending', transfer_next_at = now() WHERE id = $1`,
      [lone],
    );
    const added: TransferJob[] = [];
    let busy = new Map<string, number>();
    const queue = {
      add: async (jobs: readonly TransferJob[]) => {
        added.push(...jobs);
      },
      inFlight: async () => busy,
    };
    const logger = pino({ level: "silent" });
    const dispatcher = startTransferDispatcher({ db: app, queue, logger, pollMs: 60_000 });
    try {
      await dispatcher.stop();
      added.length = 0;
      expect(await dispatcher.dispatch()).toBe(3);
      const perProject = () => added.map((j) => (j.projectId === w.project ? "many" : j.orderId));
      expect(perProject()).toEqual(["many", "many", lone]);
      // Jobs of the project still in the queue count against its share.
      added.length = 0;
      busy = new Map([[w.project, 1]]);
      expect(await dispatcher.dispatch()).toBe(2);
      expect(perProject()).toEqual(["many", lone]);
    } finally {
      await dispatcher.stop();
      await query(db.ownerUrl, `UPDATE sales_order SET transfer_next_at = NULL`);
    }
  });
});

describe("queue with Valkey", () => {
  let valkey: Valkey;
  beforeAll(async () => {
    valkey = await startValkey();
  }, 120_000);
  afterAll(() => valkey?.stop());

  test("the dispatcher queues due orders, the worker sends them; nothing twice", async () => {
    // Earlier tests left no due order of these projects except the ones made here.
    await query(db.ownerUrl, `UPDATE sales_order SET transfer_next_at = NULL`);
    const id = await newOrder();
    await query(db.ownerUrl, `UPDATE sales_order SET transfer_next_at = now() WHERE id = $1`, [id]);
    received.length = 0;
    const logger = pino({ level: "silent" });
    const queue = createTransferQueue(valkey.url);
    const worker = startTransferWorker({ ...deps(), redisUrl: valkey.url, logger });
    await worker.ready();
    const dispatcher = startTransferDispatcher({ db: app, queue, logger, pollMs: 50 });
    try {
      for (let i = 0; i < 100 && (await transferOf(id)).transfer_status !== "sent"; i++) {
        await new Promise((r) => setTimeout(r, 50));
      }
      expect(await transferOf(id)).toMatchObject({ transfer_status: "sent", transfer_attempts: 1 });
      await new Promise((r) => setTimeout(r, 300));
      expect(received.filter((r) => r.headers["x-sfa-order-id"] === id)).toHaveLength(1);
      expect(dispatcher.lastBeat()).toBeGreaterThan(0);
      expect(await dispatcher.dispatch()).toBe(0);
    } finally {
      await dispatcher.stop();
      await worker.close();
      await queue.close();
    }
  }, 60_000);

  test("an unreadable secret: one Sentry event per project and window, every attempt logged", async () => {
    await query(db.ownerUrl, `UPDATE sales_order SET transfer_next_at = NULL`);
    const ids = [await newOrder(), await newOrder()];
    await query(
      db.ownerUrl,
      `UPDATE sales_order SET transfer_status = 'pending', transfer_next_at = now() WHERE id = ANY($1)`,
      [ids],
    );
    const events: unknown[] = [];
    const errors = {
      captureJobError: (err: unknown) => void events.push(err),
      close: async () => {},
    };
    const logger = pino({ level: "silent" });
    const queue = createTransferQueue(valkey.url);
    expect(await queue.inFlight()).toEqual(new Map());
    const worker = startTransferWorker({
      ...deps({ keys: { current: randomBytes(32) } }),
      redisUrl: valkey.url,
      logger,
      errors,
    });
    await worker.ready();
    const dispatcher = startTransferDispatcher({ db: app, queue, logger, pollMs: 50 });
    try {
      const failed = async () =>
        (await Promise.all(ids.map(transferOf))).every((t) => t.transfer_status === "failed");
      for (let i = 0; i < 100 && !(await failed()); i++) {
        await new Promise((r) => setTimeout(r, 50));
      }
      expect(await failed()).toBe(true);
      expect(events).toHaveLength(1);
    } finally {
      await dispatcher.stop();
      await worker.close();
      await queue.close();
      await query(db.ownerUrl, `UPDATE sales_order SET transfer_next_at = NULL`);
    }
  }, 60_000);
});
