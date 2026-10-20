import { Link, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/button";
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
import {
  useAssignment,
  useFieldWorkers,
  useImportOutlets,
  useOutlets,
  useProjects,
} from "@/features/queries";
import { errorText } from "@/lib/errors";
import { OUTLET_TEMPLATE } from "@/lib/outlet-file";
import { LoadState, PageTitle } from "./app-layout";

/**
 * Platform admin, Project admin: outlets of a project — import from CSV or XLSX, the list with
 * search and the «without field worker» filter, assigning field workers to selected outlets
 * (task 1.5, ADR-0015 В2), «New outlet» (task 3.5).
 */
export function OutletsPage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId/outlets" });
  const project = useProjects([projectId])[0]?.data;
  return (
    <>
      <Link to="/" className="text-sm text-muted-foreground hover:underline">
        ← Projects
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <PageTitle>Outlets{project ? `: ${project.name}` : ""}</PageTitle>
        <Button asChild size="sm">
          <Link to="/projects/$projectId/outlets/new" params={{ projectId }}>
            New outlet
          </Link>
        </Button>
      </div>
      <ImportCard projectId={projectId} />
      <OutletList projectId={projectId} />
    </>
  );
}

function ImportCard({ projectId }: { projectId: string }) {
  const importOutlets = useImportOutlets(projectId);
  return (
    <FileImport
      title="Import outlets"
      label="Outlet file"
      upload={(file) => importOutlets.mutateAsync(file)}
      pending={importOutlets.isPending}
      counts={(r) => `Created: ${r.created}, updated: ${r.updated}, unchanged: ${r.unchanged}`}
      template={OUTLET_TEMPLATE}
    >
      CSV (UTF-8) or XLSX, first row — column names. Outlets are matched by{" "}
      <code>external_code</code>: a known code is updated, a new one is added. Columns not in the
      template become outlet attributes. Set <code>active</code> to <code>false</code> to deactivate
      an outlet.
    </FileImport>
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
      setNotice({ error: true, text: errorText(err) });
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
          {search || unassigned
            ? "No outlets match."
            : "No outlets yet: import a file or add an outlet."}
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
                <TableCell className="font-medium">
                  <Link
                    to="/projects/$projectId/outlets/$outletId"
                    params={{ projectId, outletId: o.id }}
                    className="underline"
                  >
                    {o.external_code}
                  </Link>
                </TableCell>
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
      <Pager offset={offset} total={total} onChange={setOffset} />
    </section>
  );
}
