// Language of the texts a user of the admin reads (ADR-0094 п. 6): `message` of refusals, errors of
// file rows and of publication. The admin sends `Accept-Language: ru` or `en`; the mobile app sends
// nothing and its routes are never bound, so it keeps English. Logs, Sentry and codes stay English.
import { AsyncLocalStorage } from "node:async_hooks";
import type { FastifyReply, FastifyRequest, FastifySchemaCompiler } from "fastify";
import type { FastifySchemaValidationError } from "fastify/types/schema.js";
import { ru as zodRu } from "zod/locales";
import { type $ZodErrorMap, type $ZodType, safeParse } from "zod/v4/core";
import { en, type Messages } from "./en.ts";
import { ru } from "./ru.ts";

export type { Messages } from "./en.ts";

export const LOCALES = ["en", "ru"] as const;
export type Locale = (typeof LOCALES)[number];

const CATALOGS: Record<Locale, Messages> = { en, ru };

/**
 * Language of an `Accept-Language` header: the supported language with the highest weight
 * (`ru`, `ru-RU` → `ru`; `en-GB` → `en`), otherwise English.
 */
export function localeOf(header: string | readonly string[] | undefined): Locale {
  const value = typeof header === "string" ? header : header?.join(",");
  if (!value) return "en";
  let best: Locale = "en";
  let weight = 0;
  for (const range of value.split(",")) {
    const [tag = "", ...params] = range.trim().toLowerCase().split(";");
    const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    const w = q === undefined ? 1 : Number(q.slice(2));
    const language = tag.split("-")[0];
    if (language !== "en" && language !== "ru") continue;
    if (Number.isFinite(w) && w > weight) {
      best = language;
      weight = w;
    }
  }
  return best;
}

/** The catalog of a language. */
export const messagesOf = (locale: Locale): Messages => CATALOGS[locale];

const current = new AsyncLocalStorage<Locale>();

/**
 * Hook of the admin surface (`preValidation`, callback style): validation, guards, the handler
 * and the services it calls run with the language of the request.
 */
export function bindLocale(request: FastifyRequest, _reply: FastifyReply, done: () => void) {
  current.run(localeOf(request.headers["accept-language"]), done);
}

/** Language of the current admin request; English outside one (mobile, jobs, commands). */
export const currentLocale = (): Locale => current.getStore() ?? "en";

/** Catalog of the current request ({@link currentLocale}). */
export const messages = (): Messages => CATALOGS[currentLocale()];

/** Runs `fn` with a language, as a request of that language would (tests, jobs). */
export const withLocale = <T>(locale: Locale, fn: () => T): T => current.run(locale, fn);

const ZOD_ERRORS: Partial<Record<Locale, $ZodErrorMap>> = { ru: zodRu().localeError };

// Same marker as fastify-type-provider-zod, so its helpers still recognise the errors.
const ZOD_VALIDATION = Symbol.for("ZodFastifySchemaValidationError");

/**
 * The validator of fastify-type-provider-zod with Zod's texts in the language of the request
 * (`Invalid input` → `Неверный ввод`). Messages written in a schema stay as written.
 */
export const validatorCompiler: FastifySchemaCompiler<$ZodType> =
  ({ schema }) =>
  (data) => {
    const error = ZOD_ERRORS[currentLocale()];
    const result = safeParse(schema, data, error === undefined ? undefined : { error });
    if (!result.error) return { value: result.data };
    return {
      error: result.error.issues.map(
        ({ path, code, message, ...params }) =>
          ({
            [ZOD_VALIDATION]: true,
            keyword: code,
            instancePath: `/${path.join("/")}`,
            schemaPath: `#/${path.join("/")}/${code}`,
            message,
            params,
          }) as FastifySchemaValidationError,
      ),
    };
  };
