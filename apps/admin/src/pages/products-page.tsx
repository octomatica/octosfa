import { Link, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { Input } from "@/components/ui/input";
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
  return (
    <>
      <Link to="/" className="text-sm text-muted-foreground hover:underline">
        ← Projects
      </Link>
      <PageTitle>Products{project ? `: ${project.name}` : ""}</PageTitle>
      <FileImport
        title="Import products"
        label="Product file"
        upload={(file) => importProducts.mutateAsync(file)}
        pending={importProducts.isPending}
        counts={(r) => `Created: ${r.created}, updated: ${r.updated}, unchanged: ${r.unchanged}`}
        template={PRODUCT_TEMPLATE}
      >
        CSV (UTF-8) or XLSX, first row — column names. SKU are matched by <code>external_code</code>
        : a known code is updated, a new one is added. Columns not in the template become SKU
        attributes; an empty cell clears the value. The app shows the volume of a SKU from the
        column <code>volume</code>, in lowercase. Set <code>active</code> to <code>false</code> to
        deactivate a SKU.
      </FileImport>
      <ProductList projectId={projectId} />
    </>
  );
}

function ProductList({ projectId }: { projectId: string }) {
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
        <Input
          type="search"
          aria-label="Search products"
          placeholder="Search by code or name"
          className="max-w-sm"
          value={search}
          onChange={(e) => filter(setSearch)(e.target.value)}
        />
        <Choice
          label="Brand"
          all="All brands"
          value={brand}
          options={products.data?.brands ?? []}
          onChange={filter(setBrand)}
        />
        <Choice
          label="Category"
          all="All categories"
          value={category}
          options={products.data?.categories ?? []}
          onChange={filter(setCategory)}
        />
      </div>

      <LoadState isPending={products.isPending} error={products.error} />
      {products.data && total === 0 && (
        <p className="text-sm text-muted-foreground">
          {search || brand || category ? "No products match." : "No products yet: import a file."}
        </p>
      )}
      {page.length > 0 && (
        <Table aria-label="Products">
          <TableHeader>
            <TableRow>
              <TableHead>Code</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Brand</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Attributes</TableHead>
              <TableHead>Status</TableHead>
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
                <TableCell>{p.active ? "Active" : "Inactive"}</TableCell>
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
