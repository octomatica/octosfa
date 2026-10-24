import type { components } from "@sfa/api-client";
import { Link, useParams } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { AddIcon, EditIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SendToChat } from "@/features/chats/send-to-chat";
import { OutletForm } from "@/features/outlet-form";
import { useOutlet, useOutletAssortment, useUpdateOutlet } from "@/features/queries";
import { useT } from "@/i18n";
import { ApiError, errorText } from "@/lib/errors";
import { osmUrl, outletFormErrors, updateRequest } from "@/lib/outlet-form";
import { LIST_KIND_LABELS } from "@/lib/product-file";
import { LoadState, PageTitle } from "./app-layout";

type Outlet = components["schemas"]["Outlet"];
type OutletAssortment = components["schemas"]["OutletAssortment"];

/**
 * The card of an outlet (task 2.5, S2-3): its fields and its assortment — the SKU of every active
 * list for this outlet (a static list as is, a matrix as computed by its rules). «Edit» opens the
 * outlet form, «Deactivate» and «Activate» switch it (task 3.5, S3-6), «New task» sets a task at
 * it (task 4.9).
 */
export function OutletPage() {
  const { projectId, outletId } = useParams({
    from: "/app/projects/$projectId/outlets/$outletId",
  });
  const outlet = useOutlet(projectId, outletId);
  const assortment = useOutletAssortment(projectId, outletId);
  const t = useT().outlets;
  const notFound = outlet.error instanceof ApiError && outlet.error.status === 404;
  return (
    <>
      <Link
        to="/projects/$projectId/outlets"
        params={{ projectId }}
        className="text-sm text-muted-foreground hover:underline"
      >
        {t.back}
      </Link>
      {notFound ? (
        <p role="alert" className="text-sm text-destructive">
          {t.notFound}
        </p>
      ) : (
        <LoadState isPending={outlet.isPending} error={outlet.error} />
      )}
      {outlet.data && <OutletDetails projectId={projectId} outlet={outlet.data} />}
      {outlet.data && (
        <>
          <h2 className="text-xl font-semibold">{t.assortment}</h2>
          <LoadState isPending={assortment.isPending} error={assortment.error} />
          {assortment.data?.length === 0 && (
            <p className="text-sm text-muted-foreground">{t.noLists}</p>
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

function OutletDetails({ projectId, outlet }: { projectId: string; outlet: Outlet }) {
  const t = useT().outlets;
  const update = useUpdateOutlet(projectId, outlet.id);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | undefined>();

  async function switchActive() {
    setNotice(undefined);
    try {
      const saved = await update.mutateAsync({ active: !outlet.active });
      setNotice({
        error: false,
        text: saved.active ? t.activated : t.deactivated,
      });
    } catch (err) {
      setNotice({ error: true, text: errorText(err) });
    }
  }

  const title = <PageTitle>{t.outletTitle(outlet.external_code, outlet.name)}</PageTitle>;
  if (editing) {
    return (
      <>
        {title}
        <OutletForm
          outlet={outlet}
          submitLabel={t.save}
          onCancel={() => setEditing(false)}
          onSubmit={async (values) => {
            try {
              await update.mutateAsync(updateRequest(outlet, values));
              setEditing(false);
              setNotice({ error: false, text: t.saved });
              return undefined;
            } catch (err) {
              return outletFormErrors(err);
            }
          }}
        />
      </>
    );
  }
  return (
    <>
      {title}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          onClick={() => {
            setNotice(undefined);
            setEditing(true);
          }}
        >
          <EditIcon className="size-4" />
          {t.edit}
        </Button>
        <SendToChat entity={{ kind: "outlet", id: outlet.id }} />
        <Button
          size="sm"
          variant="outline"
          disabled={update.isPending}
          onClick={() => void switchActive()}
        >
          {outlet.active ? t.deactivate : t.activate}
        </Button>
        {/* Task 4.9: a task at this outlet; a deactivated outlet gets none (ADR-0054 п. 1). */}
        {outlet.active && (
          <Button size="sm" variant="outline" asChild>
            <Link
              to="/projects/$projectId/tasks/new"
              params={{ projectId }}
              search={{ outlet: outlet.id }}
            >
              <AddIcon className="size-4" />
              {t.newTask}
            </Link>
          </Button>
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
      <OutletCard outlet={outlet} />
    </>
  );
}

/** Prefix of the React key of an extra attribute: never the name of a standard field. */
const ATTRIBUTE = "attribute:";

function OutletCard({ outlet }: { outlet: Outlet }) {
  const t = useT().outlets;
  const facts: [string, ReactNode][] = [
    [t.code, outlet.external_code],
    [t.address, orDash(outlet.address)],
    [t.city, orDash(outlet.city)],
    [t.region, orDash(outlet.region)],
    [t.chain, orDash(outlet.chain)],
    [t.channel, orDash(outlet.channel)],
    [
      t.coordinates,
      outlet.latitude === null || outlet.longitude === null ? (
        t.noCoordinates
      ) : (
        <>
          {outlet.latitude}, {outlet.longitude} ·{" "}
          <a
            href={osmUrl(outlet.latitude, outlet.longitude)}
            target="_blank"
            rel="noreferrer"
            className="underline"
          >
            {t.openMap}
          </a>
        </>
      ),
    ],
    [t.radius, orDash(outlet.geofence_radius_m)],
    [t.timeZone, outlet.timezone],
    [t.fieldWorker, outlet.assignees.map((a) => a.name).join(", ") || "—"],
    [t.status, outlet.active ? t.active : t.inactive],
    // An extra attribute may be named like a standard field («Status»): its key is marked.
    ...Object.entries(outlet.attributes).map(([key, value]): [string, ReactNode] => [
      `${ATTRIBUTE}${key}`,
      value,
    ]),
  ];
  return (
    <Card>
      <CardContent>
        <dl
          aria-label={t.details}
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
  );
}

function ListAssortment({ assortment: { list, products } }: { assortment: OutletAssortment }) {
  const t = useT().outlets;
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
          <p className="text-sm text-muted-foreground">{t.noSku}</p>
        ) : (
          <Table aria-label={t.assortmentOf(list.key)}>
            <TableHeader>
              <TableRow>
                <TableHead>{t.code}</TableHead>
                <TableHead>{t.name}</TableHead>
                <TableHead>{t.brand}</TableHead>
                <TableHead>{t.category}</TableHead>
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
