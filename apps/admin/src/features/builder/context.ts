// What the structure tree and the editor of the builder share (task 2.9).
import type { components } from "@sfa/api-client";
import { createContext, useContext } from "react";
import type { Added, BuilderDoc } from "@/lib/builder/document";
import type { PublishedKeys } from "@/lib/builder/keys";

export type ProductList = components["schemas"]["ProductList"];

export interface BuilderState {
  doc: BuilderDoc;
  /** Applies an operation of `lib/builder/document.ts` to the draft (it then saves itself). */
  edit: (change: (doc: BuilderDoc) => BuilderDoc) => void;
  /** Adds a node (an `add…` operation) and selects it. */
  add: (operation: (doc: BuilderDoc) => Added) => void;
  published: PublishedKeys;
  /** SKU lists of the project for `per_product` blocks. */
  lists: readonly ProductList[];
  selected: string | undefined;
  select: (id: string | undefined) => void;
}

export const BuilderContext = createContext<BuilderState | null>(null);

export function useBuilder(): BuilderState {
  const state = useContext(BuilderContext);
  if (!state) throw new Error("useBuilder outside of BuilderContext");
  return state;
}
