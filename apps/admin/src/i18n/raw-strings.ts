// Interface texts written straight into JSX (ADR-0094 п. 5): JSX text with letters and string
// literals in the attributes people read. Texts go through the catalog (`useT`), so a hit is a
// text that the Russian interface would show in English.
import { parseAst } from "vite";

/** Attributes whose value people read or hear. */
const READ_ATTRIBUTES = new Set([
  "title",
  "label",
  "placeholder",
  "aria-label",
  "alt",
  "description",
]);

const LETTER = /\p{L}/u;

export interface RawString {
  line: number;
  text: string;
}

type Node = { type: string; start: number; [key: string]: unknown };

function walk(node: unknown, visit: (node: Node) => void) {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  if (node === null || typeof node !== "object") return;
  const n = node as Node;
  if (typeof n.type === "string") visit(n);
  for (const key of Object.keys(n)) {
    if (key !== "type" && key !== "start" && key !== "end") walk(n[key], visit);
  }
}

const literalText = (node: Node | null | undefined): string | undefined => {
  if (!node) return undefined;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "TemplateLiteral")
    return (node.quasis as { value: { cooked: string } }[]).map((q) => q.value.cooked).join("…");
  return undefined;
};

/** Raw interface texts of one `.tsx` source. */
export function rawStrings(source: string): RawString[] {
  const ast = parseAst(source, { lang: "tsx" });
  const found: { at: number; text: string }[] = [];
  const add = (node: Node, text: string) => {
    // JSX text starts with the line break after the tag: count from its first letter.
    if (LETTER.test(text)) found.push({ at: node.start + text.search(/\S/), text: text.trim() });
  };
  walk(ast, (node) => {
    if (node.type === "JSXText") add(node, node.value as string);
    else if (node.type === "JSXElement" || node.type === "JSXFragment") {
      // {"text"} as a child.
      for (const child of node.children as Node[]) {
        if (child.type === "JSXExpressionContainer") {
          const text = literalText(child.expression as Node);
          if (text !== undefined) add(child, text);
        }
      }
    } else if (node.type === "JSXAttribute") {
      const name = (node.name as { name: string }).name;
      if (!READ_ATTRIBUTES.has(name)) return;
      const value = node.value as Node | null;
      const text =
        value?.type === "JSXExpressionContainer"
          ? literalText(value.expression as Node)
          : literalText(value);
      if (text !== undefined) add(node, text);
    }
  });
  const lineOf = (offset: number) => source.slice(0, offset).split("\n").length;
  return found.sort((a, b) => a.at - b.at).map((f) => ({ line: lineOf(f.at), text: f.text }));
}
