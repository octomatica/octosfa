import type { components } from "@sfa/api-client";
import { Link, useParams } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useOutlet, useOutletAssortment } from "@/features/queries";
import { ApiError } from "@/lib/errors";
import { LIST_KIND_LABELS } from "@/lib/product-file";
import { LoadState, PageTitle } from "./app-layout";

type Outlet = components["schemas"]["Outlet"];
type OutletAssortment = components["schemas"]["OutletAssortment"];

/**
 * The card of an outlet (task 2.5, S2-3): its fields and its assortment — the SKU of every active
 * list for this outlet (a static list as is, a matrix as computed by its rules).
 */
export function OutletPage() {
  const { projectId, outletId } = useParams({
    from: "/app/projects/$projectId/outlets/$outletId",
  });
  const outlet = useOutlet(projectId, outletId);
  const assortment = useOutletAssortment(projectId, outletId);
  const notFound = outlet.error instanceof ApiError && outlet.error.status === 404;
  return (
    <>
      <Link
        to="/projects/$projectId/outlets"
        params={{ projectId }}
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Outlets
      </Link>
      {notFound ? (
        <p role="alert" className="text-sm text-destructive">
          No such outlet in this project.
        </p>
      ) : (
        <LoadState isPending={outlet.isPending} error={outlet.error} />
      )}
      {outlet.data && <OutletCard outlet={outlet.data} />}
      {outlet.data && (
        <>
          <h2 className="text-xl font-semibold">Assortment</h2>
          <LoadState isPending={assortment.isPending} error={assortment.error} />
          {assortment.data?.length === 0 && (
            <p className="text-sm text-muted-foreground">The project has no active lists.</p>
          )}
          {assortment.data?.map((a) => (
            <ListAssortment key={a.list.id} assortment={a} />
          ))}
        </>
      )}
    </>
  );
}

const orDash = (value: string | number | null) => (value === null ? "—" : String(value));

/** Prefix of the React key of an extra attribute: never the name of a standard field. */
const ATTRIBUTE = "attribute:";

function OutletCard({ outlet }: { outlet: Outlet }) {
  const facts: [string, string][] = [
    ["Code", outlet.external_code],
    ["Address", orDash(outlet.address)],
    ["City", orDash(outlet.city)],
    ["Region", orDash(outlet.region)],
    ["Chain", orDash(outlet.chain)],
    ["Channel", orDash(outlet.channel)],
    [
      "Coordinates",
      outlet.latitude === null || outlet.longitude === null
        ? "No coordinates"
        : `${outlet.latitude}, ${outlet.longitude}`,
    ],
    ["Geofence radius, m", orDash(outlet.geofence_radius_m)],
    ["Time zone", outlet.timezone],
    ["Field worker", outlet.assignees.map((a) => a.name).join(", ") || "—"],
    ["Status", outlet.active ? "Active" : "Inactive"],
    // An extra attribute may be named like a standard field («Status»): its key is marked.
    ...Object.entries(outlet.attributes).map(([key, value]): [string, string] => [
      `${ATTRIBUTE}${key}`,
      value,
    ]),
  ];
  return (
    <>
      <PageTitle>
        Outlet: {outlet.external_code} · {outlet.name}
      </PageTitle>
      <Card>
        <CardContent>
          <dl
            aria-label="Outlet details"
            className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm"
          >
            {facts.map(([id, value]) => (
              <div key={id} className="contents">
                <dt className="text-muted-foreground">
                  {id.startsWith(ATTRIBUTE) ? id.slice(ATTRIBUTE.length) : id}
                </dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
    </>
  );
}

function ListAssortment({ assortment: { list, products } }: { assortment: OutletAssortment }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {list.name} ({list.key})
        </CardTitle>
        <p className="text-sm text-muted-foreground">{LIST_KIND_LABELS[list.kind]}</p>
      </CardHeader>
      <CardContent>
        {products.length === 0 ? (
          <p className="text-sm text-muted-foreground">No SKU for this outlet.</p>
        ) : (
          <Table aria-label={`Assortment ${list.key}`}>
            <TableHeader>
              <TableRow>
                <TableHead>Code</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Brand</TableHead>
                <TableHead>Category</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {products.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium">{p.external_code}</TableCell>
                  <TableCell>{p.name}</TableCell>
                  <TableCell>{p.brand ?? "—"}</TableCell>
                  <TableCell>{p.category ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
