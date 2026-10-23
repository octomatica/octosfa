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
import { t as texts, useT } from "@/i18n";
import { Rich } from "@/i18n/rich";
import { LIST_KIND_LABELS, LIST_TEMPLATES } from "@/lib/product-file";
import { LoadState, PageTitle } from "./app-layout";

type ProductList = components["schemas"]["ProductList"];
type ProductListEntry = components["schemas"]["ProductListEntry"];

/**
 * Platform admin, Project admin: SKU lists of a project (task 2.5, ADR-0030 п. 2–4) — creating a
 * list, its SKU (static) or rules (matrix) page by page, and the file that replaces them.
 */
export function ProductListsPage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId/product-lists" });
  const project = useProjects([projectId])[0]?.data;
  const lists = useProductLists(projectId);
  const create = useCreateProductList(projectId);
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const selected = lists.data?.find((l) => l.id === selectedId);
  const texts = useT();
  const t = texts.productLists;
  return (
    <>
      <Link to="/" className="text-sm text-muted-foreground hover:underline">
        {texts.home.backToProjects}
      </Link>
      <PageTitle>{t.title(project?.name)}</PageTitle>
      <Card>
        <CardHeader>
          <CardTitle>{t.newList}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <p className="text-sm text-muted-foreground">{t.help}</p>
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
      {lists.data?.length === 0 && <p className="text-sm text-muted-foreground">{t.none}</p>}
      {lists.data && lists.data.length > 0 && (
        <Table aria-label={t.table}>
          <TableHeader>
            <TableRow>
              <TableHead>{t.key}</TableHead>
              <TableHead>{t.name}</TableHead>
              <TableHead>{t.kind}</TableHead>
              <TableHead>{t.size}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lists.data.map((l) => (
              <TableRow key={l.id} aria-selected={l.id === selectedId}>
                <TableCell className="font-medium">
                  <button
                    type="button"
                    className="underline"
                    aria-label={t.open(l.key)}
                    onClick={() => setSelectedId(l.id)}
                  >
                    {l.key}
                  </button>
                </TableCell>
                <TableCell>{l.name}</TableCell>
                <TableCell>{LIST_KIND_LABELS[l.kind]}</TableCell>
                <TableCell>
                  {l.kind === "static" ? t.skuCount(l.size) : t.ruleCount(l.size)}
                </TableCell>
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
  const texts = useT();
  const t = texts.productLists;
  return (
    <section aria-label={t.list(list.key)} className="grid gap-4">
      <h2 className="text-xl font-semibold">
        {list.name} ({list.key}) · {LIST_KIND_LABELS[list.kind]}
      </h2>
      <FileImport
        title={matrix ? t.importMatrix : t.importSku}
        label={t.fileLabel}
        upload={(file) => importList.mutateAsync(file)}
        pending={importList.isPending}
        counts={(r) =>
          matrix
            ? t.matrixCounts(r.accepted, r.added, r.removed)
            : t.skuCounts(r.accepted, r.added, r.removed)
        }
        template={LIST_TEMPLATES[list.kind]}
      >
        <Rich
          text={matrix ? t.matrixHelp : t.staticHelp}
          values={{
            product: <code>product_code</code>,
            outlet: <code>outlet_code</code>,
            city: <code>city</code>,
            region: <code>region</code>,
            chain: <code>chain</code>,
            channel: <code>channel</code>,
          }}
        />
      </FileImport>

      <LoadState isPending={entries.isPending} error={entries.error} />
      {entries.data && total === 0 && (
        <p className="text-sm text-muted-foreground">{matrix ? t.noRules : t.noSku}</p>
      )}
      {page.length > 0 && (
        <Table aria-label={matrix ? t.rulesTable : t.skuTable}>
          <TableHeader>
            <TableRow>
              {matrix && <TableHead>{t.outlets}</TableHead>}
              <TableHead>{t.skuCode}</TableHead>
              <TableHead>{t.skuName}</TableHead>
              <TableHead>{texts.products.brand}</TableHead>
              <TableHead>{texts.outlets.status}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.map((e) => (
              <TableRow key={entryKey(e)}>
                {matrix && <TableCell>{ruleOutlets(e)}</TableCell>}
                <TableCell className="font-medium">{e.product.external_code}</TableCell>
                <TableCell>{e.product.name}</TableCell>
                <TableCell>{e.product.brand ?? "—"}</TableCell>
                <TableCell>
                  {e.product.active ? texts.outlets.active : texts.outlets.inactive}
                </TableCell>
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
  return match.length > 0
    ? match.map(([k, v]) => `${k} = ${v}`).join(", ")
    : texts().productLists.everyOutlet;
}
