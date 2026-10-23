import { useParams } from "@tanstack/react-router";
import { useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { NoMatchIcon, ProductsIcon } from "@/components/icons";
import { SearchInput } from "@/components/search-input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { FileImport } from "@/features/file-import";
import { PAGE_SIZE, Pager, SEARCH_DELAY_MS, useDebounced } from "@/features/list-controls";
import { useImportProducts, useProducts, useProjects } from "@/features/queries";
import { useT } from "@/i18n";
import { Rich } from "@/i18n/rich";
import { PRODUCT_TEMPLATE } from "@/lib/product-file";
import { LoadState, PageTitle } from "./app-layout";

/**
 * Platform admin, Project admin: SKU of a project — import from CSV or XLSX, the list with search
 * and the brand and category filters (task 2.5, ADR-0030 п. 1).
 */
export function ProductsPage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId/products" });
  const project = useProjects([projectId])[0]?.data;
  const importProducts = useImportProducts(projectId);
  const texts = useT();
  const t = texts.products;
  return (
    <>
      <PageTitle>{t.title(project?.name)}</PageTitle>
      <FileImport
        title={t.importTitle}
        label={t.fileLabel}
        upload={(file) => importProducts.mutateAsync(file)}
        pending={importProducts.isPending}
        counts={(r) => texts.outlets.importCounts(r.created, r.updated, r.unchanged)}
        template={PRODUCT_TEMPLATE}
      >
        <Rich
          text={t.importHelp}
          values={{
            code: <code>external_code</code>,
            volume: <code>volume</code>,
            active: <code>active</code>,
            false: <code>false</code>,
          }}
        />
      </FileImport>
      <ProductList projectId={projectId} />
    </>
  );
}

function ProductList({ projectId }: { projectId: string }) {
  const texts = useT();
  const t = texts.products;
  const [search, setSearch] = useState("");
  const [brand, setBrand] = useState("");
  const [category, setCategory] = useState("");
  const [offset, setOffset] = useState(0);
  const query = useDebounced(search, SEARCH_DELAY_MS);
  const products = useProducts(projectId, {
    search: query,
    brand,
    category,
    offset,
    limit: PAGE_SIZE,
  });
  const page = products.data?.products ?? [];
  const total = products.data?.total ?? 0;

  const filter = (set: (value: string) => void) => (value: string) => {
    set(value);
    setOffset(0);
  };

  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <SearchInput
          aria-label={t.search}
          placeholder={t.searchPlaceholder}
          className="max-w-sm"
          value={search}
          onChange={(e) => filter(setSearch)(e.target.value)}
        />
        <Choice
          label={t.brand}
          all={t.allBrands}
          value={brand}
          options={products.data?.brands ?? []}
          onChange={filter(setBrand)}
        />
        <Choice
          label={t.category}
          all={t.allCategories}
          value={category}
          options={products.data?.categories ?? []}
          onChange={filter(setCategory)}
        />
      </div>

      <LoadState isPending={products.isPending} error={products.error} />
      {products.data && total === 0 && (
        <EmptyState icon={search || brand || category ? NoMatchIcon : ProductsIcon}>
          {search || brand || category ? t.noMatch : t.none}
        </EmptyState>
      )}
      {page.length > 0 && (
        <Table aria-label={t.table}>
          <TableHeader>
            <TableRow>
              <TableHead>{texts.outlets.code}</TableHead>
              <TableHead>{texts.outlets.name}</TableHead>
              <TableHead>{t.brand}</TableHead>
              <TableHead>{t.category}</TableHead>
              <TableHead>{t.attributes}</TableHead>
              <TableHead>{texts.outlets.status}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.map((p) => (
              <TableRow key={p.id}>
                <TableCell className="font-medium">{p.external_code}</TableCell>
                <TableCell>{p.name}</TableCell>
                <TableCell>{p.brand ?? "—"}</TableCell>
                <TableCell>{p.category ?? "—"}</TableCell>
                <TableCell>{attributesText(p.attributes)}</TableCell>
                <TableCell>{p.active ? texts.outlets.active : texts.outlets.inactive}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pager offset={offset} total={total} onChange={setOffset} />
    </section>
  );
}

/** `Volume: 0.5 l; Pack: 6`, or a dash for none. */
export function attributesText(attributes: Record<string, string>): string {
  const entries = Object.entries(attributes);
  return entries.length > 0 ? entries.map(([k, v]) => `${k}: ${v}`).join("; ") : "—";
}

/** A filter by one of the values the API lists; empty — every value. */
function Choice({
  label,
  all,
  value,
  options,
  onChange,
}: {
  label: string;
  all: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  return (
    <select
      aria-label={label}
      className="h-9 rounded-md border bg-transparent px-2 text-sm"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">{all}</option>
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
}
