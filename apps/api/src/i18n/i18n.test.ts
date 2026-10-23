// ADR-0094 п. 6, scenario R-3: texts of admin responses in the language of `Accept-Language`;
// the mobile app and work outside a request keep English.
import { describe, expect, test } from "vitest";
import { type AppDeps, buildApp, SURFACES } from "../app.ts";
import { createLogger } from "../logger.ts";
import { outletRows } from "../modules/catalog/outlet-rows.ts";
import { offlineModules } from "../openapi.ts";
import { en } from "./en.ts";
import { currentLocale, localeOf, messages, messagesOf, withLocale } from "./index.ts";
import { plural } from "./plural.ts";
import { ru } from "./ru.ts";

describe("localeOf", () => {
  test.each([
    [undefined, "en"],
    ["", "en"],
    ["ru", "ru"],
    ["ru-RU", "ru"],
    ["RU-ru", "ru"],
    ["en", "en"],
    ["en-GB,en;q=0.9", "en"],
    ["ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7", "ru"],
    ["en;q=0.5, ru;q=0.8", "ru"],
    ["pl-PL,pl;q=0.9", "en"],
    ["pl,ru;q=0.3", "ru"],
    ["ru;q=0", "en"],
    ["ru;q=abc", "en"],
    ["rus", "en"],
    ["*", "en"],
  ])("%j → %s", (header, locale) => {
    expect(localeOf(header)).toBe(locale);
  });

  test("a repeated header is read as one list", () => {
    expect(localeOf(["pl", "ru-RU"])).toBe("ru");
  });
});

describe("messages", () => {
  test("English outside a request, the given language inside withLocale", () => {
    expect(currentLocale()).toBe("en");
    expect(messages()).toBe(en);
    expect(withLocale("ru", () => messages().common.notFound)).toBe("Не найдено");
    expect(messagesOf("ru")).toBe(ru);
  });

  test("every Russian text is in Russian", () => {
    const texts = (node: object): string[] =>
      Object.values(node).flatMap((v) =>
        typeof v === "string" ? [v] : typeof v === "object" && v !== null ? texts(v) : [],
      );
    const english = texts(en);
    const russian = texts(ru);
    expect(russian).toHaveLength(english.length);
    for (const text of russian) expect(text).toMatch(/[а-яё]/i);
  });

  test("every text with values builds in both languages", () => {
    // `[3]` reads as a number, a string and a list alike: enough to run every text once.
    const built = (node: object): string[] =>
      Object.values(node).flatMap((v) =>
        typeof v === "function"
          ? [String(v(...Array.from({ length: v.length }, () => [3])))]
          : typeof v === "object" && v !== null
            ? built(v)
            : [],
      );
    const english = built(en);
    const russian = built(ru);
    expect(russian).toHaveLength(english.length);
    for (const text of english) expect(text).toContain("3");
    for (const text of russian) expect(text).toMatch(/[а-яё]/i);
  });

  test("Russian counts", () => {
    expect([1, 2, 5, 11, 21, 22, 25].map((n) => plural(n, "строка", "строки", "строк"))).toEqual([
      "строка",
      "строки",
      "строк",
      "строк",
      "строка",
      "строки",
      "строк",
    ]);
    expect(ru.file.tooLong(1)).toBe("Не больше 1 символа");
    expect(ru.file.tooLong(500)).toBe("Не больше 500 символов");
    expect(ru.file.tooManyRows(20_000)).toBe("Слишком много строк: не больше 20000 строк в файле");
    expect(ru.users.tooManyRows(1000)).toBe(
      "Слишком много строк: не больше 1000 пользователей в файле",
    );
    expect(ru.reports.tooManyActive(3)).toBe(
      "3 ваши выгрузки ещё готовятся: дождитесь одной из них",
    );
  });

  test("errors of file rows follow the language of the request", () => {
    const table = {
      header: ["external_code", "name", "latitude"],
      rows: [{ row: 2, cells: ["", "Shop", "x"] }],
    };
    expect(outletRows(table).errors.map((e) => e.message)).toEqual([
      "The outlet code is required",
      "Not a number",
    ]);
    expect(withLocale("ru", () => outletRows(table).errors.map((e) => e.message))).toEqual([
      "Нужен код точки",
      "Не число",
    ]);
  });
});

describe("responses", () => {
  const okDb: AppDeps["db"] = { ping: async () => {} };
  const app = async () =>
    buildApp({ db: okDb, logger: createLogger("silent"), ...offlineModules() });
  const admin = SURFACES.admin.prefix;

  test("a guard refusal of the admin: English by default, Russian for ru", async () => {
    const server = await app();
    const english = await server.inject({ url: `${admin}/tenants` });
    const russian = await server.inject({
      url: `${admin}/tenants`,
      headers: { "accept-language": "ru-RU,ru;q=0.9" },
    });
    await server.close();
    expect(english.statusCode).toBe(401);
    expect(english.json().message).toBe("Missing, invalid or expired access token");
    expect(russian.statusCode).toBe(401);
    expect(russian.json()).toMatchObject({
      statusCode: 401,
      error: "Unauthorized",
      message: "Токен доступа отсутствует, неверен или истёк",
    });
  });

  test("validation: Zod's texts and the texts of a schema in the language of the request", async () => {
    const server = await app();
    const empty = await server.inject({
      method: "POST",
      url: `${admin}/tenants`,
      headers: { "accept-language": "ru" },
      payload: { name: "" },
    });
    const zone = await server.inject({
      method: "POST",
      url: `${admin}/tenants/00000000-0000-4000-8000-000000000000/projects`,
      headers: { "accept-language": "ru" },
      payload: { name: "Merch", timezone: "nowhere" },
    });
    const english = await server.inject({
      method: "POST",
      url: `${admin}/tenants/00000000-0000-4000-8000-000000000000/projects`,
      payload: { name: "Merch", timezone: "nowhere" },
    });
    await server.close();
    expect(empty.statusCode).toBe(400);
    expect(empty.json().message).toMatch(/^body\/name Слишком маленькое значение/);
    expect(zone.statusCode).toBe(400);
    expect(zone.json().message).toBe("body/timezone Не часовой пояс IANA, например Europe/Warsaw");
    expect(english.json().message).toBe("body/timezone Not an IANA time zone, e.g. Europe/Warsaw");
  });

  test("the mobile app keeps English whatever it sends", async () => {
    const server = await app();
    const res = await server.inject({
      url: `${SURFACES.mobile.prefix}/projects/00000000-0000-4000-8000-000000000000/config/1`,
      headers: { "accept-language": "ru" },
    });
    await server.close();
    expect(res.statusCode).toBe(401);
    expect(res.json().message).toBe("Missing, invalid or expired access token");
  });
});
