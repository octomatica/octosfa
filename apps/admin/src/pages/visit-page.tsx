import { Link, useParams } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useVisit } from "@/features/queries";
import { ApiError } from "@/lib/errors";
import {
  answerText,
  type CardQuestion,
  cardContent,
  localDateTime,
  location,
  type VisitDetail,
  type VisitPhoto,
} from "@/lib/visit-format";
import { LoadState, PageTitle } from "./app-layout";

/**
 * The card of a visit (task 1.11, S1-A1, S1-6): outlet, employee, start and end with coordinates,
 * answers by the blocks of the visit's template, photos uploaded or waiting for upload.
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
    </>
  );
}

function VisitCard({ visit }: { visit: VisitDetail }) {
  const zone = visit.outlet.timezone;
  const { blocks, other } = cardContent(visit);
  const facts: [string, string][] = [
    ["Outlet", [visit.outlet.external_code, visit.outlet.name].join(" · ")],
    ["Address", [visit.outlet.address, visit.outlet.city].filter(Boolean).join(", ") || "—"],
    ["Employee", visit.author.name],
    ["Local date", visit.local_date],
    ["Started", `${localDateTime(visit.started_at, zone)} (${zone})`],
    ["Start location", location(visit.start)],
    ["Finished", visit.finished_at ? `${localDateTime(visit.finished_at, zone)} (${zone})` : "—"],
    ["Finish location", location(visit.finish)],
    [
      "Template",
      `${visit.template?.title ?? "Unknown template"}, config version ${visit.config_version}`,
    ],
    ["Received", `${localDateTime(visit.received_at, zone)} (${zone})`],
  ];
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
            {facts.map(([term, value]) => (
              <div key={term} className="contents">
                <dt className="text-muted-foreground">{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      {blocks.map((b) => (
        <Card key={b.key}>
          <CardHeader>
            <CardTitle>
              <h2>{b.title}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul aria-label={b.title} className="grid gap-4">
              {b.questions.map((q) => (
                <Question key={q.key} question={q} />
              ))}
            </ul>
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
                  key={a.key}
                  question={{
                    key: a.key,
                    label: a.key,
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

function Question({ question: q }: { question: CardQuestion }) {
  return (
    <li className="grid gap-2 text-sm">
      <div className="flex flex-wrap gap-x-4">
        <span className="font-medium">{q.label}</span>
        {q.type !== "photo" && <span>{answerText(q.value)}</span>}
        {q.type === "photo" && q.photos.length === 0 && <span>No photos</span>}
      </div>
      {q.photos.length > 0 && (
        <div className="flex flex-wrap gap-3">
          {q.photos.map((p, i) => (
            <Photo key={p.id} photo={p} name={`${q.label} ${i + 1}`} />
          ))}
        </div>
      )}
    </li>
  );
}

function Photo({ photo, name }: { photo: VisitPhoto; name: string }) {
  const uploaded = photo.status === "uploaded";
  return (
    <figure className="grid w-40 gap-1" aria-label={`Photo ${name}`}>
      {uploaded && photo.url ? (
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
      <figcaption className="text-xs">{uploaded ? "Uploaded" : "Waiting for upload"}</figcaption>
    </figure>
  );
}
