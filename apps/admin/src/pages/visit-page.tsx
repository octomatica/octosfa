import { Link, useParams } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useVisit } from "@/features/queries";
import { DeletedPhoto } from "@/features/retention";
import { TaskPhotos } from "@/features/task-photos";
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
 * waiting for upload, gallery ones marked with their date of shooting.
 */
export function VisitPage() {
  const { projectId, visitId } = useParams({ from: "/app/projects/$projectId/visits/$visitId" });
  const visit = useVisit(projectId, visitId);
  const notFound = visit.error instanceof ApiError && visit.error.status === 404;
  return (
    <>
      <Link
        to="/projects/$projectId/visits"
        params={{ projectId }}
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Visits
      </Link>
      {notFound ? (
        <p role="alert" className="text-sm text-destructive">
          No such visit in this project.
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
  return [
    ["Outlet", [visit.outlet.external_code, visit.outlet.name].join(" · ")],
    ["Address", [visit.outlet.address, visit.outlet.city].filter(Boolean).join(", ") || "—"],
    ["Employee", visit.author.name],
    ["Local date", visit.local_date],
    ["Plan", visit.planned ? "Planned visit" : "Unplanned"],
    ["Status", statusText(visit)],
    // RFC-4 «Прерывание», S3-4: a cancelled visit comes with its reason, without answers.
    ...(cancelled
      ? ([
          ["Cancelled at", visit.cancelled_at ? at(visit.cancelled_at) : "—"],
          ["Cancellation reason", visit.cancel_reason?.name ?? "—"],
          ...(visit.cancel_comment ? [["Comment", visit.cancel_comment] as Fact] : []),
        ] as Fact[])
      : []),
    ["Started", at(visit.started_at)],
    ["Start location", location(visit.start)],
    // S3-3: distance from the outlet and the geofence, as the server computed them at reception.
    ["Distance", geofenceDetail(visit), visit.outside_geofence === true],
    ...(cancelled
      ? []
      : ([
          ["Finished", visit.finished_at ? at(visit.finished_at) : "—"],
          ["Finish location", location(visit.finish)],
        ] as Fact[])),
    ["Duration", durationWithFlag(visit, visit.template), visit.duration_flag !== null],
    [
      "Template",
      `${visit.template?.title ?? "Unknown template"}, config version ${visit.config_version}`,
    ],
    // S3-5: the latest revision is shown; «corrected» with the time the server accepted it.
    [
      "Revision",
      visit.corrected_at
        ? `${visit.revision}, corrected ${at(visit.corrected_at)}`
        : String(visit.revision),
    ],
    ["Received", at(visit.received_at)],
    // RFC-1 «Время»: the device clock when the visit was first sent; over 10 minutes is flagged.
    [
      "Device clock",
      visit.clock_skew_flagged
        ? `${clockSkewText(visit.clock_skew_seconds)}, check the times`
        : clockSkewText(visit.clock_skew_seconds),
      visit.clock_skew_flagged,
    ],
    // ADR-0027: what the app evaluated conditions by (only the attributes they read).
    ...(visit.context
      ? ([["Outlet attributes at start", attributesText(visit.context.outlet)]] as Fact[])
      : []),
  ];
}

function VisitCard({ visit }: { visit: VisitDetail }) {
  const { blocks, other } = cardContent(visit);
  const facts = visitFacts(visit);
  return (
    <>
      <PageTitle>
        Visit: {visit.outlet.external_code} · {visit.outlet.name}
      </PageTitle>
      <Card>
        <CardContent>
          <dl
            aria-label="Visit details"
            className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm"
          >
            {facts.map(([term, value, warn]) => (
              <div key={term} className="contents">
                <dt className="text-muted-foreground">{term}</dt>
                <dd className={warn ? "text-amber-700 dark:text-amber-400" : undefined}>{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      {/* ADR-0040 п. 2: a cancelled visit comes as its header only, without answers and photos. */}
      {visit.status === "cancelled" && (
        <p className="text-sm text-muted-foreground">
          The visit was cancelled before it was finished: it has no answers or photos.
        </p>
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
              <h2>Other answers</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul aria-label="Other answers" className="grid gap-4">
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
  if (b.rows.length === 0) return <p className="text-sm text-muted-foreground">No SKU</p>;
  return (
    <div className="overflow-x-auto">
      <table aria-label={b.title} className="w-full text-sm">
        <thead>
          <tr className="border-b text-left">
            <th scope="col" className="py-2 pr-4 font-medium">
              SKU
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
  if (photos.length === 0) return <span>No photos</span>;
  return (
    <div className="flex flex-wrap gap-3">
      {photos.map((p, i) => (
        <Photo key={p.id} photo={p} name={`${name} ${i + 1}`} timeZone={visit.outlet.timezone} />
      ))}
    </div>
  );
}

function Question({ question: q, visit }: { question: CardQuestion; visit: VisitDetail }) {
  return (
    <li className="grid gap-2 text-sm">
      <div className="flex flex-wrap gap-x-4">
        <span className="font-medium">{q.label}</span>
        {q.type !== "photo" && <span>{answerText(q.value, q, visit.currency)}</span>}
        {q.type === "photo" && q.photos.length === 0 && <span>No photos</span>}
      </div>
      {q.photos.length > 0 && <Photos photos={q.photos} name={q.label} visit={visit} />}
    </li>
  );
}

function Photo({ photo, name, timeZone }: { photo: VisitPhoto; name: string; timeZone: string }) {
  const uploaded = photo.status === "uploaded";
  return (
    <figure className="grid w-40 gap-1" aria-label={`Photo ${name}`}>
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
          {uploaded ? "No preview" : "Not uploaded yet"}
        </div>
      )}
      <figcaption className="grid text-xs">
        <span>{uploaded ? "Uploaded" : "Waiting for upload"}</span>
        {/* RFC-4 «Фото»: a gallery photo is marked, with the date it was taken (from EXIF). */}
        {photo.source === "gallery" && (
          <span className="text-amber-700 dark:text-amber-400">
            From gallery, taken {localDateTime(photo.taken_at, timeZone)}
          </span>
        )}
      </figcaption>
    </figure>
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
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Tasks</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ul aria-label="Task results" className="grid gap-4">
          {visit.task_results.map((r) => (
            <li key={r.task_id} className="grid gap-2 text-sm">
              <div className="flex flex-wrap gap-x-4">
                {team ? (
                  <Link
                    to="/projects/$projectId/tasks/$taskId"
                    params={{ projectId, taskId: r.task_id }}
                    className="font-medium underline"
                  >
                    {r.task?.description ?? "Task"}
                  </Link>
                ) : (
                  <span className="font-medium">{r.task?.description ?? "Task"}</span>
                )}
                {r.task && (
                  <span className="text-muted-foreground">due {dateText(r.task.due_date)}</span>
                )}
                <span className={r.done ? "text-green-700 dark:text-green-400" : undefined}>
                  {r.done ? "Done" : "Not marked done"}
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
