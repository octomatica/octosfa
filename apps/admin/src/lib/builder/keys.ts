// Keys of the visit builder (task 2.9, RFC-2 «Правила ключей»): generated from the text, unique in
// their scope, read-only once a published version has them.

/** The `Key` of the visit-config schema: snake_case, starts with a letter, up to 64 characters. */
export const KEY_PATTERN = /^[a-z][a-z0-9_]*$/;
export const KEY_MAX_LENGTH = 64;

/**
 * A key from free text: `Shelf photo (before)` → `shelf_photo_before`. Letters with diacritics lose
 * them; anything else becomes `_`. No letter to start with — `fallback` goes first.
 */
export function slugKey(text: string, fallback: string): string {
  const slug = text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const key = /^[a-z]/.test(slug) ? slug : slug ? `${fallback}_${slug}` : fallback;
  return key.slice(0, KEY_MAX_LENGTH).replace(/_+$/, "");
}

/** `base`, or `base_2`, `base_3`… — the first one not in `taken`, still within 64 characters. */
export function uniqueKey(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `_${n}`;
    const key = `${base.slice(0, KEY_MAX_LENGTH - suffix.length)}${suffix}`;
    if (!taken.has(key)) return key;
  }
}

/** What is wrong with a key typed by the admin; `undefined` — nothing. */
export function keyError(key: string, taken: ReadonlySet<string>): string | undefined {
  if (key === "") return "Enter a key";
  if (key.length > KEY_MAX_LENGTH) return `At most ${KEY_MAX_LENGTH} characters`;
  if (!KEY_PATTERN.test(key)) {
    return "Lowercase letters, digits and _, starting with a letter";
  }
  if (taken.has(key)) return "This key is already used here";
  return undefined;
}

/** Keys that some published version of the project has: they never change (RFC-2). */
export interface PublishedKeys {
  /** Keys of templates, blocks and questions. */
  keys: ReadonlySet<string>;
  /** Option keys of each `select`/`multiselect` question key. */
  options: ReadonlyMap<string, ReadonlySet<string>>;
}

export const NO_PUBLISHED_KEYS: PublishedKeys = { keys: new Set(), options: new Map() };

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

const list = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter(isObject) : [];

const keyOf = (v: Record<string, unknown>) => (typeof v.key === "string" ? v.key : undefined);

/** Keys of every published document (versions passed the schema, but nothing is assumed). */
export function publishedKeys(documents: readonly unknown[]): PublishedKeys {
  const keys = new Set<string>();
  const options = new Map<string, Set<string>>();
  const add = (v: Record<string, unknown>) => {
    const key = keyOf(v);
    if (key !== undefined) keys.add(key);
    return key;
  };
  for (const document of documents) {
    if (!isObject(document)) continue;
    for (const template of list(document.templates)) {
      add(template);
      for (const block of list(template.blocks)) {
        add(block);
        for (const question of list(block.questions)) {
          const key = add(question);
          if (key === undefined) continue;
          const own = options.get(key) ?? new Set<string>();
          for (const option of list(question.options)) {
            const optionKey = keyOf(option);
            if (optionKey !== undefined) own.add(optionKey);
          }
          if (own.size > 0) options.set(key, own);
        }
      }
    }
  }
  return { keys, options };
}
