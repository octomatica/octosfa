import type { components } from "@sfa/api-client";
import { Link, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CreateListForm, listFormErrors } from "@/features/create-list-form";
import { FileImport } from "@/features/file-import";
import { PAGE_SIZE, Pager } from "@/features/list-controls";
import {
  useCreateProductList,
  useImportProductList,
  useProductListEntries,
  useProductLists,
  useProjects,
} from "@/features/queries";
import { LIST_KIND_LABELS, LIST_TEMPLATES } from "@/lib/product-file";
import { LoadState, PageTitle } from "./app-layout";

type ProductList = components["schemas"]["ProductList"];
type ProductListEntry = components["schemas"]["ProductListEntry"];

/**
 * Platform admin, Project admin: SKU lists of a project (task 2.5, ADR-0028 п. 2–4) — creating a
 * list, its SKU (static) or rules (matrix) page by page, and the file that replaces them.
 */
export function ProductListsPage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId/product-lists" });
  const project = useProjects([projectId])[0]?.data;
  const lists = useProductLists(projectId);
  const create = useCreateProductList(projectId);
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const selected = lists.data?.find((l) => l.id === selectedId);
  return (
    <>
      <Link to="/" className="text-sm text-muted-foreground hover:underline">
        ← Projects
      </Link>
      <PageTitle>Product lists{project ? `: ${project.name}` : ""}</PageTitle>
      <Card>
        <CardHeader>
          <CardTitle>New list</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <p className="text-sm text-muted-foreground">
            The key is what a visit template refers to. A static list is the same for every outlet;
            an assortment matrix picks SKU by outlet code or outlet attributes. The kind does not
            change later.
          </p>
          <CreateListForm
            onCreate={(list) =>
              create.mutateAsync(list).then(
                (created) => {
                  setSelectedId(created.id);
                  return undefined;
                },
                (err: unknown) => listFormErrors(err),
              )
            }
          />
        </CardContent>
      </Card>

      <LoadState isPending={lists.isPending} error={lists.error} />
      {lists.data?.length === 0 && (
        <p className="text-sm text-muted-foreground">No lists yet: create one.</p>
      )}
      {lists.data && lists.data.length > 0 && (
        <Table aria-label="Product lists">
          <TableHeader>
            <TableRow>
              <TableHead>Key</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Kind</TableHead>
              <TableHead>Size</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lists.data.map((l) => (
              <TableRow key={l.id} aria-selected={l.id === selectedId}>
                <TableCell className="font-medium">
                  <button
                    type="button"
                    className="underline"
                    aria-label={`Open ${l.key}`}
                    onClick={() => setSelectedId(l.id)}
                  >
                    {l.key}
                  </button>
                </TableCell>
                <TableCell>{l.name}</TableCell>
                <TableCell>{LIST_KIND_LABELS[l.kind]}</TableCell>
                <TableCell>{l.kind === "static" ? `${l.size} SKU` : `${l.size} rule(s)`}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {selected && <ListDetails key={selected.id} projectId={projectId} list={selected} />}
    </>
  );
}

function ListDetails({ projectId, list }: { projectId: string; list: ProductList }) {
  const importList = useImportProductList(projectId, list.id);
  const [offset, setOffset] = useState(0);
  const entries = useProductListEntries(projectId, list.id, offset, PAGE_SIZE);
  const page = entries.data?.entries ?? [];
  const total = entries.data?.total ?? 0;
  const matrix = list.kind === "matrix";
  return (
    <section aria-label={`List ${list.key}`} className="grid gap-4">
      <h2 className="text-xl font-semibold">
        {list.name} ({list.key}) · {LIST_KIND_LABELS[list.kind]}
      </h2>
      <FileImport
        title={matrix ? "Import matrix rules" : "Import list SKU"}
        label="List file"
        upload={(file) => importList.mutateAsync(file)}
        pending={importList.isPending}
        counts={(r) =>
          matrix
            ? `Rules: ${r.accepted}, outlet × SKU added: ${r.added}, removed: ${r.removed}`
            : `SKU: ${r.accepted}, added: ${r.added}, removed: ${r.removed}`
        }
        template={LIST_TEMPLATES[list.kind]}
      >
        {matrix ? (
          <>
            CSV (UTF-8) or XLSX. One row — one rule: <code>product_code</code> and either{" "}
            <code>outlet_code</code> or outlet attributes (<code>city</code>, <code>region</code>,{" "}
            <code>chain</code>, <code>channel</code> and the extra outlet columns); an empty cell
            matches any value. A new file replaces all rules of the list.
          </>
        ) : (
          <>
            CSV (UTF-8) or XLSX with the column <code>product_code</code>. A new file replaces the
            SKU of the list.
          </>
        )}
      </FileImport>

      <LoadState isPending={entries.isPending} error={entries.error} />
      {entries.data && total === 0 && (
        <p className="text-sm text-muted-foreground">
          {matrix ? "No rules yet: import a file." : "No SKU yet: import a file."}
        </p>
      )}
      {page.length > 0 && (
        <Table aria-label={matrix ? "Matrix rules" : "List SKU"}>
          <TableHeader>
            <TableRow>
              {matrix && <TableHead>Outlets</TableHead>}
              <TableHead>SKU code</TableHead>
              <TableHead>SKU name</TableHead>
              <TableHead>Brand</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.map((e) => (
              <TableRow key={entryKey(e)}>
                {matrix && <TableCell>{ruleOutlets(e)}</TableCell>}
                <TableCell className="font-medium">{e.product.external_code}</TableCell>
                <TableCell>{e.product.name}</TableCell>
                <TableCell>{e.product.brand ?? "—"}</TableCell>
                <TableCell>{e.product.active ? "Active" : "Inactive"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pager offset={offset} total={total} onChange={setOffset} />
    </section>
  );
}

/** A matrix may have the same SKU in many rules: the SKU and whom the rule picks key it. */
const entryKey = (e: ProductListEntry) =>
  JSON.stringify([e.product.id, e.outlet?.id ?? null, e.outlet_match]);

/** Which outlets a matrix rule picks: one outlet, attribute equalities, or every outlet. */
export function ruleOutlets(entry: ProductListEntry): string {
  if (entry.outlet) return `${entry.outlet.external_code} · ${entry.outlet.name}`;
  const match = Object.entries(entry.outlet_match);
  return match.length > 0 ? match.map(([k, v]) => `${k} = ${v}`).join(", ") : "Every outlet";
}
