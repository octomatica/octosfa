import { DeletedPhoto } from "@/features/retention";
import { useT } from "@/i18n";
import type { TaskResultPhoto } from "@/lib/tasks";
import { localDateTime } from "@/lib/visit-format";

/** Photos of a task result: uploaded or waiting for the phone to upload them. */
export function TaskPhotos({
  photos,
  name,
  timeZone,
}: {
  photos: TaskResultPhoto[];
  /** Ends the accessible names: «Task photo 1 of …». */
  name: string;
  timeZone: string;
}) {
  const m = useT().tasks;
  if (photos.length === 0) return <span className="text-muted-foreground">{m.noPhotos}</span>;
  return (
    <div className="flex flex-wrap gap-3">
      {photos.map((p, i) => {
        const uploaded = p.status === "uploaded";
        const label = m.photoLabel(i + 1, name);
        return (
          <figure key={p.id} className="grid w-40 gap-1" aria-label={label}>
            {p.deleted_at ? (
              <DeletedPhoto deletedAt={p.deleted_at} timeZone={timeZone} />
            ) : uploaded && p.url ? (
              <a href={p.url} target="_blank" rel="noreferrer">
                <img
                  src={p.url}
                  alt={label}
                  className="h-32 w-40 rounded-md border object-cover"
                  referrerPolicy="no-referrer"
                />
              </a>
            ) : (
              <div className="grid h-32 w-40 place-items-center rounded-md border border-dashed text-xs text-muted-foreground">
                {uploaded ? m.noPreview : m.notUploaded}
              </div>
            )}
            <figcaption className="grid text-xs">
              <span>{uploaded ? m.uploaded : m.waiting}</span>
              <span className="text-muted-foreground">
                {m.taken(localDateTime(p.taken_at, timeZone))}
              </span>
            </figcaption>
          </figure>
        );
      })}
    </div>
  );
}
