import type { components } from "@sfa/api-client";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { NoMatchIcon, OrderDirectoriesIcon } from "@/components/icons";
import { SearchInput } from "@/components/search-input";
import { Button } from "@/components/ui/button";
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
import {
  type ListQuery,
  useClosedDays,
  useContractRules,
  useContracts,
  useCounterparties,
  useGroupProducts,
  useImportOrderDirectory,
  usePriceLists,
  usePrices,
  useProductGroups,
  usePromoOutlets,
  usePromos,
  useStock,
  useWarehouses,
} from "@/features/orders/queries";
import { useProjects } from "@/features/queries";
import { useT } from "@/i18n";
import { Rich } from "@/i18n/rich";
import {
  DIRECTORY_COLUMNS,
  directoryCounts,
  directoryTemplate,
  ORDER_SECTIONS,
  type OrderDirectory,
  type OrderSection,
} from "@/lib/orders";
import { dateText } from "@/lib/visit-format";
import { LoadState, PageTitle } from "./app-layout";

type Ref = components["schemas"]["OrderDirectoryRef"];
type Status = "" | "true" | "false";

const FROM = "/app/projects/$projectId/order-directories";

/**
 * Platform admin, Project admin: the directories of field orders (task O.9, RFC-7 «Справочники:
 * загрузка», ADR-0130): a tab per section, the import of its files and its list; prices, stock,
 * SKU of a group, individual prices of a contract and outlets of a promo open from a row.
 */
export function OrderDirectoriesPage() {
  const { projectId } = useParams({ from: FROM });
  const { section = "groups" } = useSearch({ from: FROM });
  const navigate = useNavigate();
  const project = useProjects([projectId])[0]?.data;
  const texts = useT();
  const d = texts.orderDirectories;
  const current = ORDER_SECTIONS.find((s) => s.id === section) ?? ORDER_SECTIONS[0];
  return (
    <>
      <PageTitle>{d.title(project?.name)}</PageTitle>
      <p className="text-sm text-muted-foreground">
        <Rich
          text={d.intro}
          values={{
            settings: (
              <Link
                to="/projects/$projectId/settings"
                params={{ projectId }}
                hash="orders"
                className="text-link underline"
              >
                {d.settingsLink}
              </Link>
            ),
          }}
        />
      </p>
      <div role="tablist" aria-label={d.sections} className="flex flex-wrap gap-1 border-b">
        {ORDER_SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            id={`tab-${s.id}`}
            aria-selected={s.id === current.id}
            aria-controls="order-directory-panel"
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${
              s.id === current.id
                ? "border-primary font-medium"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
            onClick={() =>
              void navigate({
                to: "/projects/$projectId/order-directories",
                params: { projectId },
                search: { section: s.id },
              })
            }
          >
            {d.section[s.id]}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id="order-directory-panel"
        aria-labelledby={`tab-${current.id}`}
        className="grid gap-6"
      >
        <div className="grid gap-4 lg:grid-cols-2">
          {current.files.map((file) => (
            <DirectoryImport key={file} projectId={projectId} directory={file} />
          ))}
        </div>
        <SectionList key={current.id} projectId={projectId} section={current.id} />
      </div>
    </>
  );
}

function DirectoryImport({
  projectId,
  directory,
}: {
  projectId: string;
  directory: OrderDirectory;
}) {
  const upload = useImportOrderDirectory(projectId, directory);
  const d = useT().orderDirectories;
  return (
    <FileImport
      title={d.importTitle[directory]}
      label={d.fileLabel(d.importTitle[directory])}
      upload={(file) => upload.mutateAsync(file)}
      pending={upload.isPending}
      counts={directoryCounts}
      template={directoryTemplate(directory)}
    >
      <Rich
        text={d.importHelp}
        values={{
          columns: (
            <>
              {DIRECTORY_COLUMNS[directory].map((c, i) => (
                <span key={c}>
                  {i > 0 && ", "}
                  <code>{c}</code>
                </span>
              ))}
            </>
          ),
        }}
      />{" "}
      {d.fileHelp[directory]}
    </FileImport>
  );
}

function SectionList({ projectId, section }: { projectId: string; section: OrderSection }) {
  switch (section) {
    case "groups":
      return <Groups projectId={projectId} />;
    case "price-lists":
      return <PriceLists projectId={projectId} />;
    case "warehouses":
      return <Warehouses projectId={projectId} />;
    case "counterparties":
      return <Counterparties projectId={projectId} />;
    case "contracts":
      return <Contracts projectId={projectId} />;
    case "promos":
      return <Promos projectId={projectId} />;
    case "closed-days":
      return <ClosedDays projectId={projectId} />;
  }
}

interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
}

/** A table of a list, or its empty state: `filtered` — a search or a filter is set. */
function DataTable<T>({
  label,
  rows,
  rowKey,
  columns,
  filtered,
  selected,
  onSelect,
}: {
  label: string;
  rows: readonly T[];
  rowKey: (row: T) => string;
  columns: Column<T>[];
  filtered: boolean;
  /** The row whose details are open, and how to open them: a button in the last column. */
  selected?: string | undefined;
  onSelect?: { label: string; open: (row: T) => void } | undefined;
}) {
  const d = useT().orderDirectories;
  if (rows.length === 0) {
    return (
      <EmptyState icon={filtered ? NoMatchIcon : OrderDirectoriesIcon}>
        {filtered ? d.noMatch : d.none}
      </EmptyState>
    );
  }
  return (
    <Table aria-label={label}>
      <TableHeader>
        <TableRow>
          {columns.map((c) => (
            <TableHead key={c.header}>{c.header}</TableHead>
          ))}
          {onSelect && <TableHead />}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => {
          const key = rowKey(row);
          return (
            <TableRow key={key} aria-selected={selected === key ? true : undefined}>
              {columns.map((c) => (
                <TableCell key={c.header}>{c.cell(row)}</TableCell>
              ))}
              {onSelect && (
                <TableCell className="text-right">
                  <Button
                    size="sm"
                    variant={selected === key ? "default" : "outline"}
                    aria-pressed={selected === key}
                    onClick={() => onSelect.open(row)}
                  >
                    {onSelect.label}
                  </Button>
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/** Search (optional) and the status filter of a list; changing either goes to the first page. */
function useListFilter(withSearch = true) {
  const [search, setSearch] = useState("");
  const [active, setActive] = useState<Status>("");
  const [offset, setOffset] = useState(0);
  const debounced = useDebounced(search, SEARCH_DELAY_MS);
  const query: ListQuery = {
    ...(withSearch ? { search: debounced } : {}),
    active,
    offset,
    limit: PAGE_SIZE,
  };
  return {
    query,
    offset,
    setOffset,
    filtered: debounced.trim() !== "" || active !== "",
    controls: (label: string) => (
      <Filters
        label={label}
        search={withSearch ? search : undefined}
        onSearch={(v) => {
          setSearch(v);
          setOffset(0);
        }}
        active={active}
        onActive={(v) => {
          setActive(v);
          setOffset(0);
        }}
      />
    ),
  };
}

function Filters({
  label,
  search,
  onSearch,
  active,
  onActive,
}: {
  label: string;
  search: string | undefined;
  onSearch: (value: string) => void;
  active: Status;
  onActive: (value: Status) => void;
}) {
  const d = useT().orderDirectories;
  return (
    <div className="flex flex-wrap items-center gap-4">
      {search !== undefined && (
        <SearchInput
          aria-label={d.search(label)}
          placeholder={d.searchPlaceholder}
          className="max-w-sm"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
        />
      )}
      <select
        aria-label={d.statusFilter(label)}
        className="h-9 rounded-md border bg-transparent px-2 text-sm"
        value={active}
        onChange={(e) => onActive(e.target.value as Status)}
      >
        <option value="">{d.anyStatus}</option>
        <option value="true">{d.active}</option>
        <option value="false">{d.inactive}</option>
      </select>
    </div>
  );
}

function useCommon() {
  const texts = useT();
  const d = texts.orderDirectories;
  const status = (active: boolean) => (active ? d.active : d.inactive);
  const ref = (r: Ref | null) => (r ? `${r.external_code} · ${r.name}` : "—");
  return {
    d,
    status,
    ref,
    code: <T extends { external_code: string }>(): Column<T> => ({
      header: d.code,
      cell: (r) => <span className="font-medium">{r.external_code}</span>,
    }),
    name: <T extends { name: string }>(): Column<T> => ({ header: d.name, cell: (r) => r.name }),
    state: <T extends { active: boolean }>(): Column<T> => ({
      header: d.status,
      cell: (r) => status(r.active),
    }),
  };
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="grid gap-4">
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Groups({ projectId }: { projectId: string }) {
  const c = useCommon();
  const [active, setActive] = useState<Status>("");
  const groups = useProductGroups(projectId, { active });
  const [open, setOpen] = useState<Ref | undefined>();
  const byId = new Map((groups.data ?? []).map((g) => [g.id, g]));
  return (
    <Section title={c.d.section.groups}>
      <Filters
        label={c.d.section.groups}
        search={undefined}
        onSearch={() => {}}
        active={active}
        onActive={setActive}
      />
      <LoadState isPending={groups.isPending} error={groups.error} />
      {groups.data && (
        <DataTable
          label={c.d.section.groups}
          rows={groups.data}
          rowKey={(g) => g.id}
          filtered={active !== ""}
          selected={open?.id}
          onSelect={{ label: c.d.products, open: setOpen }}
          columns={[
            c.code(),
            c.name(),
            {
              header: c.d.parent,
              cell: (g) => c.ref(g.parent_id ? (byId.get(g.parent_id) ?? null) : null),
            },
            { header: c.d.sortIndex, cell: (g) => g.sort_index ?? "—" },
            { header: c.d.productCount, cell: (g) => g.products },
            c.state(),
          ]}
        />
      )}
      {open && (
        <GroupProducts
          key={open.id}
          projectId={projectId}
          ownerId={open.id}
          title={c.d.groupProducts(c.ref(open))}
          refHeader={c.d.product}
          extra={[]}
        />
      )}
    </Section>
  );
}

type OwnedPage<T> = { total: number; rows: ({ product: Ref; active: boolean } & T)[] };

/** Rows of an owner by the code of their SKU: SKU of a group, prices, stock. */
function OwnedRows<T>({
  title,
  filter,
  rows,
  refHeader,
  extra,
}: {
  title: string;
  filter: ReturnType<typeof useListFilter>;
  rows: { data?: OwnedPage<T> | undefined; isPending: boolean; error: Error | null };
  refHeader: string;
  extra: Column<{ product: Ref; active: boolean } & T>[];
}) {
  const c = useCommon();
  return (
    <section aria-label={title} className="grid gap-4 rounded-lg border p-4">
      <h3 className="font-medium">{title}</h3>
      {filter.controls(title)}
      <LoadState isPending={rows.isPending} error={rows.error} />
      {rows.data && (
        <DataTable
          label={title}
          rows={rows.data.rows}
          rowKey={(r) => r.product.id}
          filtered={filter.filtered}
          columns={[
            { header: refHeader, cell: (r) => c.ref(r.product) },
            ...extra,
            { header: c.d.status, cell: (r) => c.status(r.active) },
          ]}
        />
      )}
      <Pager offset={filter.offset} total={rows.data?.total ?? 0} onChange={filter.setOffset} />
    </section>
  );
}

function PriceLists({ projectId }: { projectId: string }) {
  const c = useCommon();
  const [active, setActive] = useState<Status>("");
  const lists = usePriceLists(projectId, { active });
  const [open, setOpen] = useState<Ref | undefined>();
  return (
    <Section title={c.d.section["price-lists"]}>
      <Filters
        label={c.d.section["price-lists"]}
        search={undefined}
        onSearch={() => {}}
        active={active}
        onActive={setActive}
      />
      <LoadState isPending={lists.isPending} error={lists.error} />
      {lists.data && (
        <DataTable
          label={c.d.section["price-lists"]}
          rows={lists.data}
          rowKey={(r) => r.id}
          filtered={active !== ""}
          selected={open?.id}
          onSelect={{ label: c.d.prices, open: setOpen }}
          columns={[
            c.code(),
            c.name(),
            { header: c.d.priceCount, cell: (r) => r.prices },
            c.state(),
          ]}
        />
      )}
      {open && (
        <PriceRows
          key={open.id}
          projectId={projectId}
          ownerId={open.id}
          title={c.d.pricesOf(c.ref(open))}
          refHeader={c.d.product}
          extra={[
            { header: c.d.price, cell: (r) => r.price },
            { header: c.d.updated, cell: (r) => dateText(r.updated_at.slice(0, 10)) },
          ]}
        />
      )}
    </Section>
  );
}

function Warehouses({ projectId }: { projectId: string }) {
  const c = useCommon();
  const [active, setActive] = useState<Status>("");
  const stores = useWarehouses(projectId, { active });
  const [open, setOpen] = useState<Ref | undefined>();
  return (
    <Section title={c.d.section.warehouses}>
      <Filters
        label={c.d.section.warehouses}
        search={undefined}
        onSearch={() => {}}
        active={active}
        onActive={setActive}
      />
      <LoadState isPending={stores.isPending} error={stores.error} />
      {stores.data && (
        <DataTable
          label={c.d.section.warehouses}
          rows={stores.data}
          rowKey={(r) => r.id}
          filtered={active !== ""}
          selected={open?.id}
          onSelect={{ label: c.d.stock, open: setOpen }}
          columns={[
            c.code(),
            c.name(),
            { header: c.d.stockCount, cell: (r) => r.stock },
            c.state(),
          ]}
        />
      )}
      {open && (
        <StockRows
          key={open.id}
          projectId={projectId}
          ownerId={open.id}
          title={c.d.stockOf(c.ref(open))}
          refHeader={c.d.product}
          extra={[
            { header: c.d.quantity, cell: (r) => r.quantity },
            { header: c.d.updated, cell: (r) => dateText(r.updated_at.slice(0, 10)) },
          ]}
        />
      )}
    </Section>
  );
}

function Counterparties({ projectId }: { projectId: string }) {
  const c = useCommon();
  const filter = useListFilter();
  const page = useCounterparties(projectId, filter.query);
  return (
    <Section title={c.d.section.counterparties}>
      {filter.controls(c.d.section.counterparties)}
      <LoadState isPending={page.isPending} error={page.error} />
      {page.data && (
        <DataTable
          label={c.d.section.counterparties}
          rows={page.data.counterparties}
          rowKey={(r) => r.id}
          filtered={filter.filtered}
          columns={[
            c.code(),
            c.name(),
            { header: c.d.contractCount, cell: (r) => r.contracts },
            c.state(),
          ]}
        />
      )}
      <Pager offset={filter.offset} total={page.data?.total ?? 0} onChange={filter.setOffset} />
    </Section>
  );
}

function Contracts({ projectId }: { projectId: string }) {
  const c = useCommon();
  const filter = useListFilter();
  const page = useContracts(projectId, filter.query);
  const [open, setOpen] = useState<Ref | undefined>();
  return (
    <Section title={c.d.section.contracts}>
      {filter.controls(c.d.section.contracts)}
      <LoadState isPending={page.isPending} error={page.error} />
      {page.data && (
        <DataTable
          label={c.d.section.contracts}
          rows={page.data.contracts}
          rowKey={(r) => r.id}
          filtered={filter.filtered}
          selected={open?.id}
          onSelect={{ label: c.d.priceRules, open: setOpen }}
          columns={[
            c.code(),
            c.name(),
            { header: c.d.outlet, cell: (r) => c.ref(r.outlet) },
            { header: c.d.counterparty, cell: (r) => c.ref(r.counterparty) },
            { header: c.d.priceList, cell: (r) => c.ref(r.price_list) },
            { header: c.d.warehouse, cell: (r) => c.ref(r.warehouse) },
            { header: c.d.ruleCount, cell: (r) => r.price_rules },
            c.state(),
          ]}
        />
      )}
      <Pager offset={filter.offset} total={page.data?.total ?? 0} onChange={filter.setOffset} />
      {open && <ContractRules key={open.id} projectId={projectId} contract={open} />}
    </Section>
  );
}

function ContractRules({ projectId, contract }: { projectId: string; contract: Ref }) {
  const c = useCommon();
  const rules = useContractRules(projectId, contract.id);
  const title = c.d.rulesOf(c.ref(contract));
  return (
    <section aria-label={title} className="grid gap-4 rounded-lg border p-4">
      <h3 className="font-medium">{title}</h3>
      <LoadState isPending={rules.isPending} error={rules.error} />
      {rules.data && (
        <DataTable
          label={title}
          rows={rules.data}
          rowKey={(r) => r.id}
          filtered={false}
          columns={[
            {
              header: c.d.ruleFor,
              cell: (r) =>
                r.product ? c.d.ruleProduct(c.ref(r.product)) : c.d.ruleGroup(c.ref(r.group)),
            },
            { header: c.d.priceList, cell: (r) => c.ref(r.price_list) },
            c.state(),
          ]}
        />
      )}
    </section>
  );
}

function Promos({ projectId }: { projectId: string }) {
  const c = useCommon();
  const filter = useListFilter();
  const page = usePromos(projectId, filter.query);
  const [open, setOpen] = useState<Ref | undefined>();
  return (
    <Section title={c.d.section.promos}>
      {filter.controls(c.d.section.promos)}
      <LoadState isPending={page.isPending} error={page.error} />
      {page.data && (
        <DataTable
          label={c.d.section.promos}
          rows={page.data.promos}
          rowKey={(r) => r.id}
          filtered={filter.filtered}
          selected={open?.id}
          onSelect={{ label: c.d.outlets, open: setOpen }}
          columns={[
            c.code(),
            c.name(),
            { header: c.d.startsOn, cell: (r) => dateText(r.starts_on) },
            { header: c.d.endsOn, cell: (r) => dateText(r.ends_on) },
            { header: c.d.outletCount, cell: (r) => r.outlets },
            c.state(),
          ]}
        />
      )}
      <Pager offset={filter.offset} total={page.data?.total ?? 0} onChange={filter.setOffset} />
      {open && <PromoOutlets key={open.id} projectId={projectId} promo={open} />}
    </Section>
  );
}

function PromoOutlets({ projectId, promo }: { projectId: string; promo: Ref }) {
  const c = useCommon();
  const filter = useListFilter();
  const page = usePromoOutlets(projectId, promo.id, filter.query);
  const title = c.d.outletsOf(c.ref(promo));
  return (
    <section aria-label={title} className="grid gap-4 rounded-lg border p-4">
      <h3 className="font-medium">{title}</h3>
      {filter.controls(title)}
      <LoadState isPending={page.isPending} error={page.error} />
      {page.data && (
        <DataTable
          label={title}
          rows={page.data.rows}
          rowKey={(r) => r.outlet.id}
          filtered={filter.filtered}
          columns={[
            { header: c.d.outlet, cell: (r) => c.ref(r.outlet) },
            { header: c.d.status, cell: (r) => c.status(r.active) },
          ]}
        />
      )}
      <Pager offset={filter.offset} total={page.data?.total ?? 0} onChange={filter.setOffset} />
    </section>
  );
}

function ClosedDays({ projectId }: { projectId: string }) {
  const c = useCommon();
  const filter = useListFilter(false);
  const page = useClosedDays(projectId, filter.query);
  return (
    <Section title={c.d.section["closed-days"]}>
      {filter.controls(c.d.section["closed-days"])}
      <LoadState isPending={page.isPending} error={page.error} />
      {page.data && (
        <DataTable
          label={c.d.section["closed-days"]}
          rows={page.data.days}
          rowKey={(r) => r.id}
          filtered={filter.filtered}
          columns={[
            { header: c.d.outlet, cell: (r) => c.ref(r.outlet) },
            { header: c.d.date, cell: (r) => dateText(r.date) },
            c.state(),
          ]}
        />
      )}
      <Pager offset={filter.offset} total={page.data?.total ?? 0} onChange={filter.setOffset} />
    </Section>
  );
}

interface OwnerProps<T> {
  projectId: string;
  ownerId: string;
  title: string;
  refHeader: string;
  extra: Column<{ product: Ref; active: boolean } & T>[];
}

function GroupProducts({ projectId, ownerId, ...view }: OwnerProps<object>) {
  const filter = useListFilter();
  const rows = useGroupProducts(projectId, ownerId, filter.query);
  return <OwnedRows filter={filter} rows={rows} {...view} />;
}

function PriceRows({
  projectId,
  ownerId,
  ...view
}: OwnerProps<{ price: string; updated_at: string }>) {
  const filter = useListFilter();
  const rows = usePrices(projectId, ownerId, filter.query);
  return <OwnedRows filter={filter} rows={rows} {...view} />;
}

function StockRows({
  projectId,
  ownerId,
  ...view
}: OwnerProps<{ quantity: number; updated_at: string }>) {
  const filter = useListFilter();
  const rows = useStock(projectId, ownerId, filter.query);
  return <OwnedRows filter={filter} rows={rows} {...view} />;
}
