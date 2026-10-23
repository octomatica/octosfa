// A catalog text with elements inside (ADR-0094 п. 4): `{name}` in the text is replaced by the
// node of that name, so the order of words stays the translator's.
import { Fragment, type ReactNode } from "react";

/** «Outlets are matched by {code}» with `{ code: <code>external_code</code> }`. */
export function Rich({ text, values }: { text: string; values: Record<string, ReactNode> }) {
  const parts = text.split(/\{(\w+)\}/);
  return (
    <>
      {parts.map((part, i) => (
        // Odd parts are the names between braces.
        // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed text
        <Fragment key={i}>{i % 2 === 1 ? (values[part] ?? `{${part}}`) : part}</Fragment>
      ))}
    </>
  );
}
