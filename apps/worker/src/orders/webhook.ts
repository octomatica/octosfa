// Connector «Вебхук» (task O.8, RFC-7 «Коннекторы», ADR-0134 п. 5, 6): `POST` of the JSON of the
// order to the address of the project, signed with HMAC-SHA256 of the body; any 2xx — delivered.
// The address is chosen by the client, so the request is guarded (ADR-0134 п. 6): only http(s),
// no redirects, 30 s for the whole request (not only a silent socket: a receiver that trickles
// bytes is cut too; a 2xx is decided by its status, a body is not waited for), and — unless `allowPrivate` (local work, tests) — no loopback, private,
// link-local or other special address, checked on the address the connection really uses (the
// `lookup` of the request), so a name that resolves elsewhere a second later cannot slip through.
import { createHmac } from "node:crypto";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { orderWebhookSchema } from "@sfa/config";
import type { OrderConnector, OutgoingOrder, SendOutcome } from "./connector.ts";

export const WEBHOOK_TIMEOUT_MS = 30_000;
/** Text of an error kept on the order (`transfer_error`) and shown in the admin. */
export const ERROR_MAX_LENGTH = 500;
const BODY_SNIPPET = 200;
/** Bytes of a non-2xx answer read at most: enough for the snippet in any UTF-8. */
const SNIPPET_BYTES = 4096;

export const SIGNATURE_HEADER = "x-sfa-signature";

/** `sha256=<hex>`: HMAC-SHA256 of the raw body with the whole secret (`whsec_…`) as the key. */
export function signature(secret: string, body: Buffer | string): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  blocked.addSubnet(net, prefix, "ipv6");
}

/**
 * Loopback, private, link-local, shared, documentation, multicast or reserved; IPv4 inside IPv6
 * (mapped, NAT64, 6to4) is refused whole rather than unpacked.
 */
export function isSpecialAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped?.[1]) return blocked.check(mapped[1], "ipv4");
  const family = isIP(address);
  if (family === 0) return true;
  return blocked.check(address, family === 4 ? "ipv4" : "ipv6");
}

class AddressRefused extends Error {
  readonly code = "EADDRNOTALLOWED";
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/** `lookup` of the request: resolves as usual, refuses a special address of the answer. */
function guardedLookup(
  hostname: string,
  options: { all?: boolean | undefined },
  callback: LookupCallback,
) {
  dnsLookup(hostname, { all: true }, (err, addresses) => {
    if (err) return callback(err, []);
    if (addresses.length === 0 || addresses.some((a) => isSpecialAddress(a.address))) {
      return callback(new AddressRefused(`${hostname} resolves to a special address`), []);
    }
    if (options.all) return callback(null, addresses);
    const first = addresses[0] as LookupAddress;
    return callback(null, first.address, first.family);
  });
}

export interface WebhookOptions {
  url: string;
  secret: string;
  allowPrivate: boolean;
  timeoutMs?: number;
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);
const oneLine = (text: string) => text.replace(/[\p{Cc}\s]+/gu, " ").trim();

export function createWebhookConnector(options: WebhookOptions): OrderConnector {
  return {
    kind: "webhook",
    send: (order) => post(options, order),
  };
}

async function post(options: WebhookOptions, order: OutgoingOrder): Promise<SendOutcome> {
  // The body always matches the contract: a bug here must not reach the client's system.
  const checked = orderWebhookSchema.safeParse(order.body);
  if (!checked.success) throw new Error("webhook body does not match its contract");
  let url: URL;
  try {
    url = new URL(options.url);
  } catch {
    return { ok: false, error: "The webhook address is not a valid URL" };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, error: "The webhook address must be http(s)" };
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!options.allowPrivate && isIP(host) !== 0 && isSpecialAddress(host)) {
    return { ok: false, error: `Address not allowed: ${host} is a private or special address` };
  }
  const body = Buffer.from(JSON.stringify(order.body), "utf8");
  const timeoutMs = options.timeoutMs ?? WEBHOOK_TIMEOUT_MS;
  const send = url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise<SendOutcome>((resolve) => {
    let settled = false;
    let deadline: NodeJS.Timeout | undefined;
    const done = (outcome: SendOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      // The answer is decided: nothing more is read, the connection is not reused.
      req.destroy();
      resolve(
        outcome.ok ? outcome : { ok: false, error: clip(outcome.error, ERROR_MAX_LENGTH - 1) },
      );
    };
    /** Set once the status of a non-2xx answer is known: its text is what is read until then. */
    let finish: (() => void) | undefined;
    const req = send(
      url,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": String(body.length),
          "user-agent": "OctoSFA-Webhook/1",
          "x-sfa-event": order.body.event,
          "x-sfa-order-id": order.body.order.id,
          "x-sfa-delivery-attempt": String(order.attempt),
          [SIGNATURE_HEADER]: signature(options.secret, body),
        },
        ...(options.allowPrivate ? {} : { lookup: guardedLookup }),
        // A new connection, closed after the answer: no socket of one receiver is kept.
        agent: false,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 200 && status < 300) {
          done({ ok: true });
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        finish = () => {
          const text = oneLine(
            Buffer.concat(chunks)
              .toString("utf8")
              .slice(0, BODY_SNIPPET * 2),
          );
          const what =
            status >= 300 && status < 400 ? `Redirect ${status} is not followed` : `HTTP ${status}`;
          done({ ok: false, error: text ? `${what}: ${clip(text, BODY_SNIPPET)}` : what });
        };
        res.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size >= SNIPPET_BYTES) finish?.();
        });
        res.on("end", () => finish?.());
        res.on("error", () => finish?.());
      },
    );
    deadline = setTimeout(() => {
      // A non-2xx whose body trickles: its status is the answer. Otherwise — no answer in time.
      if (finish) finish();
      else done({ ok: false, error: `Timeout after ${Math.round(timeoutMs / 1000)} s` });
    }, timeoutMs);
    req.on("error", (err: NodeJS.ErrnoException) => {
      if (err instanceof AddressRefused) {
        done({ ok: false, error: `Address not allowed: ${err.message}` });
        return;
      }
      done({ ok: false, error: `Connection failed: ${err.code ?? "error"}` });
    });
    req.end(body);
  });
}
