// Links of an answer, checked in the stream (ADR-0122 п. 5). The model links the articles it used
// as `[Title](help:<id>)`. A Markdown link is held back until it closes and goes out checked: a link
// to an article the user may read stays, any other link (a made-up address, `javascript:`, another
// site, an article of another role) leaves only its text. Closed by default: every `[`, `]`, `<` and
// `\` outside a link that stays goes out escaped, so no other Markdown (a reference link, an
// autolink, nested brackets, a label past HOLD_LIMIT) can make a link of the text.

/** Longest text held back while waiting for a link to close. */
export const HOLD_LIMIT = 300;

/**
 * An inline Markdown link (or image) as a whole, at the start of the text: `[label](href)`,
 * `[label](<href>)`, `[label](href "title")`; the href may hold one level of parentheses.
 */
const LINK =
  /^\[([^\]\n]*)\]\(\s*(<[^>\n]*>|(?:[^()\s]|\([^()\s]*\))*)(?:\s+(?:"[^"\n]*"|'[^'\n]*'|\([^()\n]*\)))?\s*\)/;
/** The start of a link, not closed yet: `[label`, `[label]`, `[label](href`. */
const OPEN = /^\[[^\]\n]*(?:\](?:\((?:[^()\n]|\([^()\n]*\)?)*)?)?$/;
/** What Markdown could build a link of, outside a link that stays. */
const MARKUP = /[[\]<\\]/;
const MARKUP_ALL = /[[\]<\\]/g;

/** The text with nothing Markdown could make a link of. */
export const escaped = (text: string): string => text.replace(MARKUP_ALL, "\\$&");

const HELP = /^help:([a-z0-9][a-z0-9/-]*)$/;

export class LinkFilter {
  readonly #canRead: (id: string) => boolean;
  #held = "";
  /** Ids of the articles linked, in order of their first link. */
  readonly linked: string[] = [];

  /** `canRead` — the article exists and is visible to the roles of the user. */
  constructor(canRead: (id: string) => boolean) {
    this.#canRead = canRead;
  }

  /** The text of a piece of the answer that can go out now. */
  push(text: string): string {
    this.#held += text;
    let out = "";
    let rest = this.#held;
    for (;;) {
      const at = rest.search(MARKUP);
      if (at === -1) {
        out += rest;
        rest = "";
        break;
      }
      out += rest.slice(0, at);
      rest = rest.slice(at);
      if (rest.startsWith("[")) {
        const link = LINK.exec(rest);
        if (link) {
          out += this.#checked(link[1] ?? "", link[2] ?? "");
          rest = rest.slice(link[0].length);
          continue;
        }
        if (OPEN.test(rest) && rest.length < HOLD_LIMIT) break;
      }
      // Not a link, or held too long: the character is text.
      out += escaped(rest.slice(0, 1));
      rest = rest.slice(1);
    }
    this.#held = rest;
    return out;
  }

  /** The end of the answer: what is still held goes out as text. */
  end(): string {
    const rest = this.#held;
    this.#held = "";
    return escaped(rest);
  }

  #checked(label: string, href: string): string {
    const id = HELP.exec(href)?.[1];
    if (id === undefined || !this.#canRead(id)) return escaped(label);
    if (!this.linked.includes(id)) this.linked.push(id);
    return `[${escaped(label)}](help:${id})`;
  }
}
