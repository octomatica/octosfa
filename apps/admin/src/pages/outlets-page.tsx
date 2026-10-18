import type { components } from "@sfa/api-client";
import { Link, useParams } from "@tanstack/react-router";
import { type ChangeEvent, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useAssignment,
  useFieldWorkers,
  useImportOutlets,
  useOutlets,
  useProjects,
} from "@/features/queries";
import { ApiError, CANNOT_REACH } from "@/lib/errors";
import {
  fileBase64,
  fileFormat,
  MAX_FILE_BYTES,
  TEMPLATE_FILE_NAME,
  templateCsv,
} from "@/lib/outlet-file";
import { LoadState, PageTitle } from "./app-layout";

type ImportResult = components["schemas"]["ImportOutletsResult"];

export const PAGE_SIZE = 50;

/** Search waits for a pause in typing: one request per word, not per key. */
export const SEARCH_DELAY_MS = 300;

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

const message = (err: unknown) => (err instanceof ApiError ? err.message : CANNOT_REACH);

/**
 * Platform admin, Project admin: outlets of a project — import from CSV or XLSX, the list with
 * search and the «without field worker» filter, assigning field workers to selected outlets
 * (task 1.5, ADR-0015 В2).
 */
export function OutletsPage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId/outlets" });
  const project = useProjects([projectId])[0]?.data;
  return (
    <>
      <Link to="/" className="text-sm text-muted-foreground hover:underline">
        ← Projects
      </Link>
      <PageTitle>Outlets{project ? `: ${project.name}` : ""}</PageTitle>
      <ImportCard projectId={projectId} />
      <OutletList projectId={projectId} />
    </>
  );
}

function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([templateCsv()], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = TEMPLATE_FILE_NAME;
  a.click();
  URL.revokeObjectURL(url);
}

function ImportCard({ projectId }: { projectId: string }) {
  const importOutlets = useImportOutlets(projectId);
  const [file, setFile] = useState<File | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [result, setResult] = useState<ImportResult | undefined>();

  async function upload() {
    if (!file) return;
    const format = fileFormat(file.name);
    if (!format) return setError("Choose a .csv or .xlsx file");
    if (file.size > MAX_FILE_BYTES) return setError("The file is larger than 10 MB");
    setError(undefined);
    setResult(undefined);
    try {
      setResult(
        await importOutlets.mutateAsync({ format, content_base64: await fileBase64(file) }),
      );
    } catch (err) {
      setError(message(err));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Import outlets</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <p className="text-sm text-muted-foreground">
          CSV (UTF-8) or XLSX, first row — column names. Outlets are matched by{" "}
          <code>external_code</code>: a known code is updated, a new one is added. Columns not in
          the template become outlet attributes. Set <code>active</code> to <code>false</code> to
          deactivate an outlet.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Input
            type="file"
            aria-label="Outlet file"
            accept=".csv,.xlsx"
            className="max-w-sm"
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              setFile(e.target.files?.[0]);
              setResult(undefined);
              setError(undefined);
            }}
          />
          <Button onClick={() => void upload()} disabled={!file || importOutlets.isPending}>
            {importOutlets.isPending ? "Importing…" : "Import"}
          </Button>
          <Button variant="link" onClick={downloadTemplate}>
            Download template
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {result && <ImportSummary result={result} />}
      </CardContent>
    </Card>
  );
}

function ImportSummary({ result }: { result: ImportResult }) {
  return (
    <div className="grid gap-2">
      <p role="status" className="text-sm">
        Created: {result.created}, updated: {result.updated}, unchanged: {result.unchanged}
        {result.errors.length > 0 &&
          `, rows with errors: ${new Set(result.errors.map((e) => e.row)).size}`}
      </p>
      {result.errors.length > 0 && (
        <Table aria-label="Rows with errors">
          <TableHeader>
            <TableRow>
              <TableHead>Row</TableHead>
              <TableHead>Column</TableHead>
              <TableHead>Problem</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.errors.map((e) => (
              <TableRow key={`${e.row}-${e.column ?? ""}-${e.code}`}>
                <TableCell>{e.row}</TableCell>
                <TableCell>{e.column ?? ""}</TableCell>
                <TableCell>{e.message}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

function OutletList({ projectId }: { projectId: string }) {
  const [search, setSearch] = useState("");
  const [unassigned, setUnassigned] = useState(false);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [worker, setWorker] = useState("");
  const [notice, setNotice] = useState<{ error: boolean; text: string } | undefined>();
  const query = useDebounced(search, SEARCH_DELAY_MS);
  const outlets = useOutlets(projectId, { search: query, unassigned, offset, limit: PAGE_SIZE });
  const workers = useFieldWorkers(projectId);
  const assignment = useAssignment(projectId);

  const page = outlets.data?.outlets ?? [];
  const total = outlets.data?.total ?? 0;
  const allSelected = page.length > 0 && page.every((o) => selected.has(o.id));

  const filterChanged = () => {
    setOffset(0);
    setSelected(new Set());
  };
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  async function apply(userId: string | null) {
    setNotice(undefined);
    try {
      const { changed } = await assignment.mutateAsync({ userId, outletIds: [...selected] });
      setSelected(new Set());
      setNotice({
        error: false,
        text: userId ? `Assigned to ${changed} outlet(s)` : `Unassigned ${changed} outlet(s)`,
      });
    } catch (err) {
      setNotice({ error: true, text: message(err) });
    }
  }

  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <Input
          type="search"
          aria-label="Search outlets"
          placeholder="Search by code, name, address or city"
          className="max-w-sm"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            filterChanged();
          }}
        />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={unassigned}
            onChange={(e) => {
              setUnassigned(e.target.checked);
              filterChanged();
            }}
          />
          Without field worker
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span>{selected.size} selected</span>
        <select
          aria-label="Field worker"
          className="h-9 rounded-md border bg-transparent px-2"
          value={worker}
          onChange={(e) => setWorker(e.target.value)}
        >
          <option value="">Choose a field worker…</option>
          {workers.data?.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
        <Button
          size="sm"
          disabled={selected.size === 0 || !worker || assignment.isPending}
          onClick={() => void apply(worker)}
        >
          Assign field worker
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={selected.size === 0 || assignment.isPending}
          onClick={() => void apply(null)}
        >
          Unassign
        </Button>
        {workers.data?.length === 0 && (
          <span className="text-muted-foreground">The project has no field workers yet.</span>
        )}
      </div>
      {notice && (
        <p
          role={notice.error ? "alert" : "status"}
          className={notice.error ? "text-sm text-destructive" : "text-sm"}
        >
          {notice.text}
        </p>
      )}

      <LoadState isPending={outlets.isPending} error={outlets.error} />
      {outlets.data && total === 0 && (
        <p className="text-sm text-muted-foreground">
          {search || unassigned ? "No outlets match." : "No outlets yet: import a file."}
        </p>
      )}
      {page.length > 0 && (
        <Table aria-label="Outlets">
          <TableHeader>
            <TableRow>
              <TableHead>
                <input
                  type="checkbox"
                  aria-label="Select all on this page"
                  checked={allSelected}
                  onChange={() =>
                    setSelected((s) => {
                      const next = new Set(s);
                      for (const o of page) {
                        if (allSelected) next.delete(o.id);
                        else next.add(o.id);
                      }
                      return next;
                    })
                  }
                />
              </TableHead>
              <TableHead>Code</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Address</TableHead>
              <TableHead>City</TableHead>
              <TableHead>Time zone</TableHead>
              <TableHead>Field worker</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.map((o) => (
              <TableRow key={o.id}>
                <TableCell>
                  <input
                    type="checkbox"
                    aria-label={`Select ${o.external_code}`}
                    checked={selected.has(o.id)}
                    onChange={() => toggle(o.id)}
                  />
                </TableCell>
                <TableCell className="font-medium">{o.external_code}</TableCell>
                <TableCell>{o.name}</TableCell>
                <TableCell>{o.address}</TableCell>
                <TableCell>{o.city}</TableCell>
                <TableCell>{o.timezone}</TableCell>
                <TableCell>
                  {o.assignees.length > 0 ? o.assignees.map((a) => a.name).join(", ") : "—"}
                </TableCell>
                <TableCell>{o.active ? "Active" : "Inactive"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {total > PAGE_SIZE && (
        <div className="flex items-center gap-3 text-sm">
          <Button
            size="sm"
            variant="outline"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          >
            Previous
          </Button>
          <span>
            {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of {total}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={offset + PAGE_SIZE >= total}
            onClick={() => setOffset(offset + PAGE_SIZE)}
          >
            Next
          </Button>
        </div>
      )}
    </section>
  );
}
