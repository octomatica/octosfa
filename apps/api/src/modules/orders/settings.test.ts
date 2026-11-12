// Task O.9 against a migrated Postgres: «Заказы» of the project settings (RFC-7 «Настройки
// проекта», ADR-0135) — defaults, a change of some fields, no orders without a VAT rate (O-1), the
// rate as typed, rights and isolation, the switch in the project for every admin role (ADR-0136
// п. 7); and O-1 end to end through the API: a field worker with
// «Может создавать заказы» gets `settings.orders.enabled` in the pull, one without it does not.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query } from "../../../test/db.ts";
import { mobileToken } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";

const API = SURFACES.admin.prefix;
const MOBILE = SURFACES.mobile.prefix;
const P = IDS.project;
const OTHER = IDS.otherProject;
const URL = `/projects/${P}/order-settings`;

let h: Harness;
const tokens = { platformAdmin: "", projectAdmin: "", observer: "", supervisor: "" };

async function token(email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${API}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

beforeAll(async () => {
  h = await harness();
  tokens.platformAdmin = await token(USERS.platformAdmin.email);
  tokens.projectAdmin = await token(USERS.projectAdmin.email);
  tokens.observer = await token(USERS.observer.email);
  tokens.supervisor = await token(USERS.supervisor.email);
});
afterAll(() => h.close());

function call(method: "GET" | "PATCH", url: string, payload?: object, as = tokens.projectAdmin) {
  return h.app.inject({
    method,
    url: `${API}${url}`,
    headers: { authorization: `Bearer ${as}` },
    ...(payload ? { payload } : {}),
  });
}

const stored = async () =>
  (
    await query<{ orders_enabled: boolean; order_vat_rate: string | null }>(
      h.db.ownerUrl,
      "SELECT orders_enabled, order_vat_rate::text FROM project WHERE id = $1",
      [P],
    )
  )[0];

describe("order settings", () => {
  test("defaults of a new project: off, the warehouse may be changed, no VAT rate", async () => {
    const res = await call("GET", URL);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      enabled: false,
      allow_price_list_edit: false,
      allow_warehouse_edit: true,
      discount_edit: false,
      delivery_type_enabled: false,
      promo_enabled: false,
      vat_rate: null,
    });
  });

  test("O-1: orders are not turned on without a VAT rate; nothing changes", async () => {
    const res = await call("PATCH", URL, { enabled: true, discount_edit: true });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/^body\/vat_rate /);
    expect(await stored()).toEqual({ orders_enabled: false, order_vat_rate: null });
    expect((await call("GET", URL)).json().discount_edit).toBe(false);
  });

  test("a bad rate — 400 at the field; a comma is a decimal point; 0 and 99.99 are the bounds", async () => {
    for (const vat_rate of ["100", "-1", "abc", "22.555", "", "99.999"]) {
      const res = await call("PATCH", URL, { vat_rate });
      expect(res.statusCode, vat_rate).toBe(400);
      expect(res.json().message, vat_rate).toContain("vat_rate");
    }
    const res = await call("PATCH", URL, { vat_rate: "7,5" });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().vat_rate).toBe("7.50");
    for (const [vat_rate, saved] of [
      ["0", "0.00"],
      ["99.99", "99.99"],
    ]) {
      const bound = await call("PATCH", URL, { vat_rate });
      expect(bound.statusCode, bound.body).toBe(200);
      expect(bound.json().vat_rate).toBe(saved);
    }
  });

  test("the rate and the switch together; a field left out keeps its value", async () => {
    const on = await call("PATCH", URL, { enabled: true, vat_rate: "22", promo_enabled: true });
    expect(on.statusCode, on.body).toBe(200);
    expect(on.json()).toMatchObject({ enabled: true, vat_rate: "22.00", promo_enabled: true });
    expect(await stored()).toEqual({ orders_enabled: true, order_vat_rate: "22.00" });

    const res = await call("PATCH", URL, { allow_warehouse_edit: false });
    expect(res.json()).toMatchObject({
      enabled: true,
      vat_rate: "22.00",
      promo_enabled: true,
      allow_warehouse_edit: false,
    });
    // The rate cannot be cleared while orders are on.
    expect((await call("PATCH", URL, { vat_rate: null })).statusCode).toBe(400);
    const off = await call("PATCH", URL, { enabled: false, vat_rate: null });
    expect(off.json()).toMatchObject({ enabled: false, vat_rate: null });
    expect(h.sink.text).toContain("orders.settings_changed");
  });

  test("the project carries the switch for every role of the admin: the menu item «Orders» (ADR-0136 п. 7)", async () => {
    const flag = async (as: string) => {
      const res = await call("GET", `/projects/${P}`, undefined, as);
      expect(res.statusCode, res.body).toBe(200);
      return res.json().orders_enabled;
    };
    const roles = [tokens.platformAdmin, tokens.projectAdmin, tokens.supervisor, tokens.observer];
    for (const as of roles) expect(await flag(as)).toBe(false);
    expect((await call("PATCH", URL, { enabled: true, vat_rate: "22" })).statusCode).toBe(200);
    for (const as of roles) expect(await flag(as)).toBe(true);
    expect((await call("PATCH", URL, { enabled: false })).statusCode).toBe(200);
    expect(await flag(tokens.observer)).toBe(false);
  });

  test("an unknown field — 400", async () => {
    expect((await call("PATCH", URL, { connector: "webhook" })).statusCode).toBe(400);
  });

  test("Platform admin changes them; observer and supervisor — 403; another project — 404", async () => {
    expect((await call("GET", URL, undefined, tokens.platformAdmin)).statusCode).toBe(200);
    expect((await call("GET", URL, undefined, tokens.observer)).statusCode).toBe(403);
    expect((await call("PATCH", URL, { enabled: false }, tokens.supervisor)).statusCode).toBe(403);
    expect((await call("GET", `/projects/${OTHER}/order-settings`)).statusCode).toBe(404);
    expect(
      (await call("PATCH", `/projects/${OTHER}/order-settings`, { promo_enabled: true }))
        .statusCode,
    ).toBe(404);
  });
});

describe("O-1 through the admin API", () => {
  const pullOrders = async (email: string) => {
    const res = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/projects/${P}/sync/pull`,
      headers: { authorization: `Bearer ${await mobileToken(h, email)}` },
      payload: { streams: {} },
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json().settings.orders;
  };

  test("the field worker with the flag gets orders, the supervisor and a worker without it do not", async () => {
    const flag = await call("PATCH", `/projects/${P}/users/${USERS.fieldWorker.id}`, {
      can_order: true,
    });
    expect(flag.statusCode, flag.body).toBe(200);
    expect(flag.json().user.can_order).toBe(true);
    expect(
      (await call("PATCH", URL, { enabled: true, vat_rate: "22", discount_edit: true })).statusCode,
    ).toBe(200);

    expect(await pullOrders(USERS.fieldWorker.email)).toMatchObject({
      enabled: true,
      discount_edit: true,
      vat_rate: "22.00",
    });
    expect((await pullOrders(USERS.supervisor.email)).enabled).toBe(false);

    const off = await call("PATCH", `/projects/${P}/users/${USERS.fieldWorker.id}`, {
      can_order: false,
    });
    expect(off.json().user.can_order).toBe(false);
    expect((await pullOrders(USERS.fieldWorker.email)).enabled).toBe(false);
  });
});
