// What the structure tree and the editor of the builder share (task 2.9).
import type { components } from "@sfa/api-client";
import type { VisitConfig } from "@sfa/config";
import { createContext, useContext } from "react";
import type { Added, BuilderDoc } from "@/lib/builder/document";
import type { PublishedKeys } from "@/lib/builder/keys";
import type { Outlet, ProjectCatalog } from "@/lib/builder/preview";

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
  /**
   * A change of the structure (a drag, a deletion): applied like {@link edit}, and the screen warns
   * when it breaks a condition's «only backwards» reference (task 2.10).
   */
  restructure: (change: (doc: BuilderDoc) => BuilderDoc) => void;
  /** The draft as `@sfa/config` types it, with safe defaults (`looseConfig`). */
  config: VisitConfig;
  /** Attributes of the project's outlets and SKU for the condition editor. */
  catalog: ProjectCatalog;
  /** Outlets of the project for the preview. */
  outlets: readonly Outlet[];
  projectId: string;
}

export const BuilderContext = createContext<BuilderState | null>(null);

export function useBuilder(): BuilderState {
  const state = useContext(BuilderContext);
  if (!state) throw new Error("useBuilder outside of BuilderContext");
  return state;
}
