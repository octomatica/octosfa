// The connector of the orders of a project (task O.8, ADR-0134 п. 1–3): the sealed webhook secret,
// the table's checks, the due orders without a context, and the schedule of a hand-over not moving
// `change_seq` of the order.
import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, test } from "vitest";
import { A, B, migratedDatabase, ownerQuery, rejectionCode } from "../test/db.ts";
import { createAppDatabase } from "./app.ts";
import {
  ConnectorKeyError,
  connectorKeyId,
  isCurrent,
  openSecret,
  parseConnectorKey,
  SecretUnreadable,
  sealSecret,
} from "./connector-secret.ts";
import { createPlatformDatabase } from "./platform.ts";

describe("connector secret box", () => {
  const owner = { tenantId: A.tenant, projectId: A.project };
  const key = randomBytes(32);
  const keys = { current: key };

  test("opens with the key and the project that sealed it", () => {
    const sealed = sealSecret(keys, owner, "whsec_secret");
    expect(sealed.nonce).toHaveLength(12);
    expect(sealed.ciphertext.toString("utf8")).not.toContain("whsec_secret");
    expect(sealed.keyId).toBe(connectorKeyId(key));
    expect(openSecret(keys, owner, sealed)).toBe("whsec_secret");
    expect(isCurrent(keys, sealed)).toBe(true);
  });

  test("two seals of the same secret differ (random nonce)", () => {
    const a = sealSecret(keys, owner, "s");
    const b = sealSecret(keys, owner, "s");
    expect(a.nonce.equals(b.nonce)).toBe(false);
    expect(a.ciphertext.equals(b.ciphertext)).toBe(false);
  });

  test("another project, changed bytes or another key do not open it", () => {
    const sealed = sealSecret(keys, owner, "whsec_secret");
    const other = { tenantId: B.tenant, projectId: B.project };
    expect(() => openSecret(keys, other, sealed)).toThrow(SecretUnreadable);
    const flipped = Buffer.from(sealed.ciphertext);
    flipped[0] = (flipped[0] ?? 0) ^ 1;
    expect(() => openSecret(keys, owner, { ...sealed, ciphertext: flipped })).toThrow(
      "webhook secret cannot be opened: corrupt",
    );
    expect(() => openSecret(keys, owner, { ...sealed, nonce: Buffer.alloc(3) })).toThrow(
      SecretUnreadable,
    );
    expect(() => openSecret({ current: randomBytes(32) }, owner, sealed)).toThrow(
      "webhook secret cannot be opened: unknown_key",
    );
  });

  test("during a change of the key the previous key still opens old boxes", () => {
    const sealed = sealSecret(keys, owner, "whsec_old");
    const rotated = { current: randomBytes(32), previous: key };
    expect(openSecret(rotated, owner, sealed)).toBe("whsec_old");
    expect(isCurrent(rotated, sealed)).toBe(false);
    const resealed = sealSecret(rotated, owner, openSecret(rotated, owner, sealed));
    expect(openSecret({ current: rotated.current }, owner, resealed)).toBe("whsec_old");
  });

  test("the key of the environment: 32 bytes in base64, the message never carries it", () => {
    const text = key.toString("base64");
    expect(parseConnectorKey(text, "K")?.equals(key)).toBe(true);
    expect(parseConnectorKey(` ${text} `, "K")?.equals(key)).toBe(true);
    expect(parseConnectorKey(undefined, "K")).toBeUndefined();
    expect(parseConnectorKey("", "K")).toBeUndefined();
    for (const bad of [randomBytes(16).toString("base64"), "not base64!", `${text}x`]) {
      expect(() => parseConnectorKey(bad, "K")).toThrow(ConnectorKeyError);
      try {
        parseConnectorKey(bad, "K");
      } catch (err) {
        expect((err as Error).message).toBe(
          "K must be 32 bytes in base64 (openssl rand -base64 32)",
        );
      }
    }
  });
});

const db = await migratedDatabase();
const app = createAppDatabase({ connectionString: db.appUrl, max: 1 });
const platform = createPlatformDatabase(db.platformUrl);
afterAll(() => Promise.all([app.close(), platform.close()]));

/** Seeded (gate/seed.sql): the pending order of project A, made due below. */
const ORDER_A = "0a000000-0000-4000-8000-00000000020d";
const ORDER_B = "0b000000-0000-4000-8000-00000000020d";
const ctxA = { tenantId: A.tenant, projectId: A.project };
const ctxB = { tenantId: B.tenant, projectId: B.project };

describe("sales_order_transfer_due", () => {
  const due = () =>
    app.withContext(
      {},
      async (tx) =>
        (
          await tx.execute<{ tenant_id: string; project_id: string; id: string; due_us: string }>(
            sql`SELECT * FROM sales_order_transfer_due(10, 10)`,
          )
        ).rows,
    );

  test("gives the ids of due orders of every project and their time, without a context", async () => {
    await app.withContext(ctxA, (tx) =>
      tx.execute(sql`UPDATE sales_order SET transfer_next_at = '2026-11-11 08:00+00'
                     WHERE id = ${ORDER_A}`),
    );
    expect(await due()).toEqual([
      {
        tenant_id: A.tenant,
        project_id: A.project,
        id: ORDER_A,
        due_us: String(Date.parse("2026-11-11T08:00:00Z") * 1000),
      },
    ]);
  });

  test("an order scheduled later is not due", async () => {
    await app.withContext(ctxB, (tx) =>
      tx.execute(sql`UPDATE sales_order SET transfer_status = 'pending',
                       transfer_next_at = now() + interval '1 hour' WHERE id = ${ORDER_B}`),
    );
    expect((await due()).map((r) => r.id)).toEqual([ORDER_A]);
  });

  test("only sfa_app may call it", async () => {
    const call = platform.transaction((tx) =>
      tx.execute(sql`SELECT * FROM sales_order_transfer_due(1, 1)`),
    );
    expect(await rejectionCode(call)).toBe("42501");
  });
});

describe("sales_order hand-over schedule", () => {
  test("moving the schedule and the status does not change change_seq", async () => {
    const seq = async () =>
      (
        await ownerQuery<{ change_seq: string }>(
          db.ownerUrl,
          "SELECT change_seq::text FROM sales_order WHERE id = $1",
          [ORDER_A],
        )
      )[0]?.change_seq;
    const before = await seq();
    await app.withContext(ctxA, (tx) =>
      tx.execute(sql`UPDATE sales_order SET transfer_status = 'failed', transfer_error = 'HTTP 500',
                       transfer_attempts = transfer_attempts + 1,
                       transfer_next_at = now() + interval '1 minute' WHERE id = ${ORDER_A}`),
    );
    expect(await seq()).toBe(before);
  });

  test("a schedule only while pending or failed", async () => {
    const sent = app.withContext(ctxA, (tx) =>
      tx.execute(sql`UPDATE sales_order SET transfer_status = 'sent', transfer_error = NULL,
                       transferred_at = now() WHERE id = ${ORDER_A}`),
    );
    expect(await rejectionCode(sent)).toBe("23514");
  });
});

describe("order_connector", () => {
  const box = { nonce: randomBytes(12), ciphertext: randomBytes(40) };

  test("each project sees only its own connector", async () => {
    const seen = await app.withContext(ctxB, (tx) =>
      tx.execute<{ project_id: string; kind: string }>(
        sql`SELECT project_id, kind FROM order_connector`,
      ),
    );
    expect(seen.rows).toEqual([{ project_id: B.project, kind: "none" }]);
    const none = await app.withContext({}, (tx) => tx.execute(sql`SELECT 1 FROM order_connector`));
    expect(none.rows).toEqual([]);
    const foreign = app.withContext(ctxB, (tx) =>
      tx.execute(sql`INSERT INTO order_connector (tenant_id, project_id, updated_by)
                     VALUES (${A.tenant}, ${A.project}, ${B.user})`),
    );
    expect(await rejectionCode(foreign)).toBe("42501");
  });

  test("a webhook needs an address and a secret; the secret is whole; the address is http(s)", async () => {
    for (const change of [
      sql`UPDATE order_connector SET kind = 'webhook', webhook_url = 'https://x.example'`,
      sql`UPDATE order_connector SET webhook_url = 'ftp://x.example'`,
      sql`UPDATE order_connector SET secret_key_id = 'k', secret_nonce = ${box.nonce}`,
      sql`UPDATE order_connector SET secret_key_id = 'k', secret_nonce = ${Buffer.alloc(3)},
            secret_ciphertext = ${box.ciphertext}, secret_prefix = 'whsec_x', secret_created_at = now()`,
    ]) {
      expect(await rejectionCode(app.withContext(ctxB, (tx) => tx.execute(change)))).toBe("23514");
    }
    await app.withContext(ctxB, (tx) =>
      tx.execute(sql`UPDATE order_connector SET kind = 'webhook', webhook_url = 'https://x.example',
                       secret_key_id = 'k', secret_nonce = ${box.nonce},
                       secret_ciphertext = ${box.ciphertext}, secret_prefix = 'whsec_x',
                       secret_created_at = now()`),
    );
  });

  test("the project of a connector never changes and a connector is not deleted", async () => {
    for (const change of [
      sql`UPDATE order_connector SET project_id = ${A.project}`,
      sql`DELETE FROM order_connector`,
    ]) {
      expect(await rejectionCode(app.withContext(ctxB, (tx) => tx.execute(change)))).toBe("42501");
    }
  });
});
