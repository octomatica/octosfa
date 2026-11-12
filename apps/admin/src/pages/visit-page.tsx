import { Link, useParams } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SendToChat } from "@/features/chats/send-to-chat";
import { useVisit } from "@/features/queries";
import { DeletedPhoto } from "@/features/retention";
import { TaskPhotos } from "@/features/task-photos";
import { t, useT } from "@/i18n";
import { canViewTeamWork } from "@/lib/access";
import { useApi } from "@/lib/api-context";
import { ApiError } from "@/lib/errors";
import {
  answerText,
  attributesText,
  type CardBlock,
  type CardProductBlock,
  type CardQuestion,
  cardContent,
  clockSkewText,
  dateText,
  durationWithFlag,
  geofenceDetail,
  localDateTime,
  location,
  productText,
  statusText,
  type VisitDetail,
  type VisitPhoto,
} from "@/lib/visit-format";
import { LoadState, PageTitle } from "./app-layout";

/**
 * The card of a visit (tasks 1.11, 2.14 and 3.6, S1-A1, S1-6, S2-A1, S3-3…S3-5): outlet, employee,
 * plan, status with the cancellation reason, start and end with coordinates, duration and distance
 * with their flags, revision and correction, the device clock; answers of all types by the blocks
 * of the visit's template, per_product blocks as a table «SKU × question», photos uploaded or
 * waiting for upload, gallery ones marked with their date of shooting; «order placed» with links
 * to the orders of the visit (O.16).
 */
export function VisitPage() {
  const { projectId, visitId } = useParams({ from: "/app/projects/$projectId/visits/$visitId" });
  const visit = useVisit(projectId, visitId);
  const notFound = visit.error instanceof ApiError && visit.error.status === 404;
  const v = useT().visits;
  return (
    <>
      <Link
        to="/projects/$projectId/visits"
        params={{ projectId }}
        className="text-sm text-muted-foreground hover:underline"
      >
        {v.backToVisits}
      </Link>
      {notFound ? (
        <p role="alert" className="text-sm text-destructive">
          {v.notFound}
        </p>
      ) : (
        <LoadState isPending={visit.isPending} error={visit.error} />
      )}
      {visit.data && <VisitCard visit={visit.data} />}
      {visit.data && visit.data.task_results.length > 0 && (
        <TaskResults projectId={projectId} visit={visit.data} />
      )}
    </>
  );
}

/** A row of the card's facts; `warn` — a value the admin should look at (S3-3). */
type Fact = [term: string, value: string, warn?: boolean];

/** Facts of the card: who, where, when, and what slice 3 adds (task 3.6). */
export function visitFacts(visit: VisitDetail): Fact[] {
  const zone = visit.outlet.timezone;
  const at = (iso: string) => `${localDateTime(iso, zone)} (${zone})`;
  const cancelled = visit.status === "cancelled";
  const v = t().visits;
  return [
    [v.outlet, [visit.outlet.external_code, visit.outlet.name].join(" · ")],
    [v.address, [visit.outlet.address, visit.outlet.city].filter(Boolean).join(", ") || "—"],
    [v.employee, visit.author.name],
    [v.localDate, visit.local_date],
    [v.plan, visit.planned ? v.plannedVisit : v.unplanned],
    [v.status, statusText(visit)],
    // RFC-4 «Прерывание», S3-4: a cancelled visit comes with its reason, without answers.
    ...(cancelled
      ? ([
          [v.cancelledAt, visit.cancelled_at ? at(visit.cancelled_at) : "—"],
          [v.reason, visit.cancel_reason?.name ?? "—"],
          ...(visit.cancel_comment ? [[v.comment, visit.cancel_comment] as Fact] : []),
        ] as Fact[])
      : []),
    [v.started, at(visit.started_at)],
    [v.startLocation, location(visit.start)],
    // S3-3: distance from the outlet and the geofence, as the server computed them at reception.
    [v.distance, geofenceDetail(visit), visit.outside_geofence === true],
    ...(cancelled
      ? []
      : ([
          [v.finished, visit.finished_at ? at(visit.finished_at) : "—"],
          [v.finishLocation, location(visit.finish)],
        ] as Fact[])),
    [v.duration, durationWithFlag(visit, visit.template), visit.duration_flag !== null],
    [v.template, v.templateVersion(visit.template?.title, visit.config_version)],
    // S3-5: the latest revision is shown; «corrected» with the time the server accepted it.
    [
      v.revision,
      visit.corrected_at
        ? v.correctedAt(visit.revision, at(visit.corrected_at))
        : String(visit.revision),
    ],
    [v.received, at(visit.received_at)],
    // RFC-1 «Время»: the device clock when the visit was first sent; over 10 minutes is flagged.
    [
      v.deviceClock,
      visit.clock_skew_flagged
        ? v.checkTimes(clockSkewText(visit.clock_skew_seconds))
        : clockSkewText(visit.clock_skew_seconds),
      visit.clock_skew_flagged,
    ],
    // ADR-0027: what the app evaluated conditions by (only the attributes they read).
    ...(visit.context
      ? ([[v.attributesAtStart, attributesText(visit.context.outlet)]] as Fact[])
      : []),
  ];
}

function VisitCard({ visit }: { visit: VisitDetail }) {
  const { blocks, other } = cardContent(visit);
  const facts = visitFacts(visit);
  const v = useT().visits;
  return (
    <>
      <PageTitle>{v.cardTitle(visit.outlet.external_code, visit.outlet.name)}</PageTitle>
      <SendToChat entity={{ kind: "visit", id: visit.id }} />
      <Card>
        <CardContent>
          <dl
            aria-label={v.details}
            className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm"
          >
            {facts.map(([term, value, warn]) => (
              <div key={term} className="contents">
                <dt className="text-muted-foreground">{term}</dt>
                <dd className={warn ? "text-warning" : undefined}>{value}</dd>
              </div>
            ))}
            {visit.orders.length > 0 && <VisitOrders visit={visit} />}
          </dl>
        </CardContent>
      </Card>
      {/* ADR-0040 п. 2: a cancelled visit comes as its header only, without answers and photos. */}
      {visit.status === "cancelled" && (
        <p className="text-sm text-muted-foreground">{v.cancelledNoAnswers}</p>
      )}
      {visit.status !== "cancelled" &&
        blocks.map((b) => (
          <Card key={b.key}>
            <CardHeader>
              <CardTitle>
                <h2>{b.title}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Block block={b} visit={visit} />
            </CardContent>
          </Card>
        ))}
      {other.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{v.otherAnswers}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul aria-label={v.otherAnswers} className="grid gap-4">
              {other.map((a) => (
                <Question
                  key={`${a.key} ${a.productId ?? ""}`}
                  visit={visit}
                  question={{
                    key: a.key,
                    label: a.productId ? `${a.key} · ${a.productId}` : a.key,
                    type: a.photos.length > 0 ? "photo" : "",
                    value: a.value,
                    photos: a.photos,
                  }}
                />
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </>
  );
}

function Block({ block: b, visit }: { block: CardBlock; visit: VisitDetail }) {
  if (b.repeat === "per_product") return <ProductTable block={b} visit={visit} />;
  return (
    <ul aria-label={b.title} className="grid gap-4">
      {b.questions.map((q) => (
        <Question key={q.key} question={q} visit={visit} />
      ))}
    </ul>
  );
}

/** Answers of a per_product block by SKU (S2-A1): a row per SKU of the snapshot, a column per question. */
function ProductTable({ block: b, visit }: { block: CardProductBlock; visit: VisitDetail }) {
  const v = useT().visits;
  if (b.rows.length === 0) return <p className="text-sm text-muted-foreground">{v.noSku}</p>;
  return (
    <div className="overflow-x-auto">
      <table aria-label={b.title} className="w-full text-sm">
        <thead>
          <tr className="border-b text-left">
            <th scope="col" className="py-2 pr-4 font-medium">
              {v.sku}
            </th>
            {b.questions.map((q) => (
              <th key={q.key} scope="col" className="py-2 pr-4 font-medium">
                {q.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {b.rows.map(({ product, answers }) => (
            <tr key={product.id} className="border-b align-top last:border-0">
              <th scope="row" className="py-2 pr-4 text-left font-normal">
                {productText(product)}
                {product.attrs && Object.keys(product.attrs).length > 0 && (
                  <span className="block text-xs text-muted-foreground">
                    {attributesText(product.attrs)}
                  </span>
                )}
              </th>
              {b.questions.map((q, i) => {
                const a = answers[i] ?? { value: undefined, photos: [] };
                return (
                  <td key={q.key} className="py-2 pr-4">
                    {q.type === "photo" ? (
                      <Photos
                        photos={a.photos}
                        name={`${q.label} ${product.external_code || product.name}`}
                        visit={visit}
                      />
                    ) : (
                      answerText(a.value, q, visit.currency)
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Photos({
  photos,
  name,
  visit,
}: {
  photos: VisitPhoto[];
  name: string;
  visit: VisitDetail;
}) {
  const v = useT().visits;
  if (photos.length === 0) return <span>{v.noPhotos}</span>;
  return (
    <div className="flex flex-wrap gap-3">
      {photos.map((p, i) => (
        <Photo key={p.id} photo={p} name={`${name} ${i + 1}`} timeZone={visit.outlet.timezone} />
      ))}
    </div>
  );
}

function Question({ question: q, visit }: { question: CardQuestion; visit: VisitDetail }) {
  const v = useT().visits;
  return (
    <li className="grid gap-2 text-sm">
      <div className="flex flex-wrap gap-x-4">
        <span className="font-medium">{q.label}</span>
        {q.type !== "photo" && <span>{answerText(q.value, q, visit.currency)}</span>}
        {q.type === "photo" && q.photos.length === 0 && <span>{v.noPhotos}</span>}
      </div>
      {q.photos.length > 0 && <Photos photos={q.photos} name={q.label} visit={visit} />}
    </li>
  );
}

function Photo({ photo, name, timeZone }: { photo: VisitPhoto; name: string; timeZone: string }) {
  const uploaded = photo.status === "uploaded";
  const v = useT().visits;
  return (
    <figure className="grid w-40 gap-1" aria-label={v.photo(name)}>
      {photo.deleted_at ? (
        <DeletedPhoto deletedAt={photo.deleted_at} timeZone={timeZone} />
      ) : uploaded && photo.url ? (
        <a href={photo.url} target="_blank" rel="noreferrer">
          <img
            src={photo.url}
            alt={name}
            className="h-32 w-40 rounded-md border object-cover"
            referrerPolicy="no-referrer"
          />
        </a>
      ) : (
        <div className="grid h-32 w-40 place-items-center rounded-md border border-dashed text-xs text-muted-foreground">
          {uploaded ? v.noPreview : v.notUploaded}
        </div>
      )}
      <figcaption className="grid text-xs">
        <span>{uploaded ? v.uploaded : v.waiting}</span>
        {/* RFC-4 «Фото»: a gallery photo is marked, with the date it was taken (from EXIF). */}
        {photo.source === "gallery" && (
          <span className="text-warning">
            {v.fromGallery(localDateTime(photo.taken_at, timeZone))}
          </span>
        )}
      </figcaption>
    </figure>
  );
}

/**
 * «Order placed» (task O.16, RFC-7 O-7, ADR-0140 п. 6): the orders accepted with this visit's id,
 * each a link to its card. Who opens a visit opens its orders too (`canViewOrders`).
 */
function VisitOrders({ visit }: { visit: VisitDetail }) {
  const { projectId } = useParams({ from: "/app/projects/$projectId/visits/$visitId" });
  const v = useT().visits;
  return (
    <div className="contents">
      <dt className="text-muted-foreground">{v.order}</dt>
      <dd className="flex flex-wrap gap-x-2">
        <span>{v.orderPlaced}:</span>
        {visit.orders.map((o) => (
          <Link
            key={o.id}
            to="/projects/$projectId/orders/$orderId"
            params={{ projectId, orderId: o.id }}
            className="underline"
            aria-label={v.openOrder(o.number)}
          >
            {v.orderNumber(o.number)}
          </Link>
        ))}
      </dd>
    </div>
  );
}

/**
 * Results of the outlet's tasks the visit sent (task 4.9, ADR-0057 п. 4): the task, «done», the
 * comment and the photos of the task.
 */
function TaskResults({ projectId, visit }: { projectId: string; visit: VisitDetail }) {
  const user = useApi().session.get()?.user;
  // The observer reads the results but has no task screen (ADR-0074 п. 6).
  const team = user !== undefined && canViewTeamWork(user, projectId);
  const v = useT().visits;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{v.tasks}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ul aria-label={v.taskResults} className="grid gap-4">
          {visit.task_results.map((r) => (
            <li key={r.task_id} className="grid gap-2 text-sm">
              <div className="flex flex-wrap gap-x-4">
                {team ? (
                  <Link
                    to="/projects/$projectId/tasks/$taskId"
                    params={{ projectId, taskId: r.task_id }}
                    className="font-medium underline"
                  >
                    {r.task?.description ?? v.task}
                  </Link>
                ) : (
                  <span className="font-medium">{r.task?.description ?? v.task}</span>
                )}
                {r.task && (
                  <span className="text-muted-foreground">
                    {v.due(dateText(r.task.due_date) ?? "")}
                  </span>
                )}
                <span className={r.done ? "text-success" : undefined}>
                  {r.done ? v.done : v.notMarked}
                </span>
              </div>
              {r.comment && <p className="whitespace-pre-wrap">{r.comment}</p>}
              <TaskPhotos
                photos={r.photos}
                name={r.task?.description ?? r.task_id}
                timeZone={visit.outlet.timezone}
              />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
