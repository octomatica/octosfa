// The feed of the photo report (task 5.8, RFC-5 «Фотоотчёт», S5-5): thumbnails by visit, so «before»
// and «after» of one outlet are side by side; the next 60 come with scrolling; a click opens the
// full-size photo with its card and the link to the visit.

import { Link } from "@tanstack/react-router";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { NextIcon, PhotosIcon, PreviousIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { usePhotoReport } from "@/features/queries";
import { DeletedPhoto } from "@/features/retention";
import { useT } from "@/i18n";
import {
  feedVisits,
  outletText,
  type PhotoQuery,
  type PhotoReportItem,
  type PhotoReportVisit,
  photoName,
  photoTitle,
} from "@/lib/photo-report";
import { dateText, localDateTime, localTime } from "@/lib/visit-format";

interface Opened {
  visit: PhotoReportVisit;
  photo: PhotoReportItem;
}

export function PhotoFeed({
  projectId,
  query,
  timeZone,
  canOpenVisit,
}: {
  projectId: string;
  query: PhotoQuery;
  /** The project's: times of a visit whose outlet has no zone in the marts. */
  timeZone: string;
  /** Who sees visits in the admin app (the API checks it too). */
  canOpenVisit: boolean;
}) {
  const feed = usePhotoReport(projectId, query);
  const texts = useT();
  const p = texts.photos;
  const visits = useMemo(() => feedVisits(feed.data?.pages ?? []), [feed.data]);
  // The order of the feed, for «previous» and «next» in the viewer.
  const all = useMemo(
    () => visits.flatMap((visit) => visit.photos.map((photo) => ({ visit, photo }))),
    [visits],
  );
  const [openedId, setOpenedId] = useState<string | undefined>();
  const at = all.findIndex((x) => x.photo.id === openedId);
  const opened = at >= 0 ? all[at] : undefined;

  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = feed;
  const more = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = more.current;
    // Without IntersectionObserver (old browsers, tests) the button below loads the next page;
    // after a failed page only the button retries, or the end of the feed would ask again at once.
    if (
      !target ||
      !hasNextPage ||
      isFetchNextPageError ||
      typeof IntersectionObserver === "undefined"
    )
      return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !isFetchingNextPage) void fetchNextPage();
      },
      { rootMargin: "600px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  // «Next» on the last loaded photo loads the next page and goes on to its first photo.
  const nextPhoto = async () => {
    const loaded = await fetchNextPage();
    const after = feedVisits(loaded.data?.pages ?? []).flatMap((v) => v.photos);
    const next = after[at + 1];
    if (next) setOpenedId(next.id);
  };

  if (feed.isPending) return <p className="text-sm text-muted-foreground">{p.loading}</p>;
  if (feed.error && !feed.data)
    return (
      <p role="alert" className="text-sm text-destructive">
        {p.couldNotLoad(feed.error.message)}
      </p>
    );
  if (visits.length === 0) return <EmptyState icon={PhotosIcon}>{p.none}</EmptyState>;
  return (
    <>
      <div className="grid gap-6">
        {visits.map((visit) => (
          <VisitPhotos
            key={visit.visit_id}
            projectId={projectId}
            visit={visit}
            // The outlet's zone, as the visit card shows times (ADR-0003).
            timeZone={visit.outlet.timezone ?? timeZone}
            canOpenVisit={canOpenVisit}
            onOpen={(photo) => setOpenedId(photo.id)}
          />
        ))}
      </div>
      <div ref={more} className="flex justify-center py-4">
        {hasNextPage && (
          <Button
            variant="outline"
            disabled={isFetchingNextPage}
            onClick={() => void fetchNextPage()}
          >
            {isFetchingNextPage ? texts.common.loading : p.loadMore}
          </Button>
        )}
        {feed.isFetchNextPageError && (
          <p role="alert" className="text-sm text-destructive">
            {p.couldNotLoadMore}
          </p>
        )}
      </div>
      {opened && (
        <PhotoViewer
          projectId={projectId}
          opened={opened}
          timeZone={opened.visit.outlet.timezone ?? timeZone}
          canOpenVisit={canOpenVisit}
          onPrevious={at > 0 ? () => setOpenedId(all[at - 1]?.photo.id) : undefined}
          onNext={
            at < all.length - 1
              ? () => setOpenedId(all[at + 1]?.photo.id)
              : hasNextPage && !isFetchingNextPage
                ? () => void nextPhoto()
                : undefined
          }
          onClose={() => setOpenedId(undefined)}
        />
      )}
    </>
  );
}

/** One visit: the outlet, the day and the employee above its photos in the order they were taken. */
function VisitPhotos({
  projectId,
  visit,
  timeZone,
  canOpenVisit,
  onOpen,
}: {
  projectId: string;
  visit: PhotoReportVisit;
  timeZone: string;
  canOpenVisit: boolean;
  onOpen: (photo: PhotoReportItem) => void;
}) {
  const p = useT().photos;
  const outlet = visit.outlet.name ?? p.unknownOutlet;
  const day = dateText(visit.visit_date) ?? visit.visit_date;
  return (
    <section aria-label={p.visitAt(outlet, day)} className="grid gap-2">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
        <span className="font-medium">{outletText(visit)}</span>
        <span className="text-muted-foreground">
          {day}, {localTime(visit.started_at, timeZone)} · {visit.user.name ?? p.unknownEmployee}
        </span>
        {visit.status === "cancelled" && (
          <span className="rounded bg-muted px-1.5 text-xs">{p.cancelled}</span>
        )}
        {canOpenVisit && (
          <Link
            to="/projects/$projectId/visits/$visitId"
            params={{ projectId, visitId: visit.visit_id }}
            className="text-link hover:underline"
          >
            {p.openVisit}
          </Link>
        )}
      </header>
      <ul className="flex flex-wrap gap-3">
        {visit.photos.map((photo) => (
          <li key={photo.id}>
            <PhotoCard photo={photo} timeZone={timeZone} onOpen={() => onOpen(photo)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Marks({ photo, timeZone }: { photo: PhotoReportItem; timeZone: string }) {
  const p = useT().photos;
  return (
    <>
      {/* RFC-4 «Фото»: a gallery photo is marked with the date it was taken (from EXIF). */}
      {photo.source === "gallery" && (
        <span className="text-warning">
          {p.fromGallery(localDateTime(photo.taken_at, timeZone))}
        </span>
      )}
      {photo.old_photo && <span className="text-warning">{p.oldPhoto}</span>}
    </>
  );
}

function PhotoCard({
  photo,
  timeZone,
  onOpen,
}: {
  photo: PhotoReportItem;
  timeZone: string;
  onOpen: () => void;
}) {
  const name = photoName(photo);
  const p = useT().photos;
  return (
    <figure className="grid w-44 gap-1" aria-label={p.photo(name)}>
      <button
        type="button"
        onClick={onOpen}
        aria-label={p.openPhoto(name)}
        className="rounded-md focus-visible:outline-2 focus-visible:outline-ring"
      >
        {photo.deleted_at ? (
          <DeletedPhoto deletedAt={photo.deleted_at} timeZone={timeZone} className="h-44 w-44" />
        ) : photo.thumb_url ? (
          <img
            src={photo.thumb_url}
            alt={name}
            loading="lazy"
            className="h-44 w-44 rounded-md border object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          <span className="grid h-44 w-44 place-items-center rounded-md border border-dashed text-xs text-muted-foreground">
            {p.noPreview}
          </span>
        )}
      </button>
      <figcaption className="grid text-xs">
        <span className="font-medium">{name}</span>
        <span className="text-muted-foreground">{localTime(photo.taken_at, timeZone)}</span>
        <Marks photo={photo} timeZone={timeZone} />
      </figcaption>
    </figure>
  );
}

/**
 * The full-size photo over the feed: its card, the visit, «previous» and «next» in the feed (also
 * by the arrow keys); Escape or «Close» returns to the feed.
 */
function PhotoViewer({
  projectId,
  opened,
  timeZone,
  canOpenVisit,
  onPrevious,
  onNext,
  onClose,
}: {
  projectId: string;
  opened: Opened;
  timeZone: string;
  canOpenVisit: boolean;
  onPrevious: (() => void) | undefined;
  onNext: (() => void) | undefined;
  onClose: () => void;
}) {
  const { visit, photo } = opened;
  const titleId = useId();
  const close = useRef<HTMLButtonElement>(null);
  const name = photoName(photo);
  const src = photo.url ?? photo.thumb_url;
  const dialog = useRef<HTMLDivElement>(null);
  const texts = useT();
  const p = texts.photos;
  // Focus goes into the window and back to the photo that opened it.
  useEffect(() => {
    const opener = document.activeElement;
    close.current?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft") onPrevious?.();
      else if (e.key === "ArrowRight") onNext?.();
      else if (e.key === "Tab") keepFocusIn(dialog.current, e);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onPrevious, onNext]);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a click on the dimmed backdrop closes, as Escape does
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape is handled on the window
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-overlay p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="grid max-h-full w-full max-w-5xl gap-3 overflow-auto rounded-lg border bg-background p-4 shadow-lg"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 id={titleId} className="text-xl font-semibold">
            {name}
          </h2>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={!onPrevious} onClick={onPrevious}>
              <PreviousIcon className="size-4" />
              {p.previous}
            </Button>
            <Button variant="outline" size="sm" disabled={!onNext} onClick={onNext}>
              {p.next}
              <NextIcon className="size-4" />
            </Button>
            <Button ref={close} size="sm" onClick={onClose}>
              {texts.common.close}
            </Button>
          </div>
        </div>
        {src ? (
          <img
            src={src}
            alt={name}
            className="mx-auto max-h-[70vh] w-auto rounded-md object-contain"
            referrerPolicy="no-referrer"
          />
        ) : photo.deleted_at ? (
          <DeletedPhoto deletedAt={photo.deleted_at} timeZone={timeZone} className="h-44 w-full" />
        ) : (
          <p className="text-sm text-muted-foreground">{p.notAvailable}</p>
        )}
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">{p.outlet}</dt>
          <dd>{outletText(visit)}</dd>
          <dt className="text-muted-foreground">{p.taken}</dt>
          <dd>{localDateTime(photo.taken_at, timeZone)}</dd>
          <dt className="text-muted-foreground">{p.employee}</dt>
          <dd>{visit.user.name ?? p.unknownEmployee}</dd>
          <dt className="text-muted-foreground">{p.question}</dt>
          <dd>{photoTitle(photo)}</dd>
          {photo.product && (
            <>
              <dt className="text-muted-foreground">{p.sku}</dt>
              <dd>{photo.product.name ?? p.unknownSku}</dd>
            </>
          )}
        </dl>
        <div className="flex flex-wrap gap-x-4 text-xs">
          <Marks photo={photo} timeZone={timeZone} />
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          {canOpenVisit && (
            <Link
              to="/projects/$projectId/visits/$visitId"
              params={{ projectId, visitId: visit.visit_id }}
              className="text-link hover:underline"
            >
              {p.openVisit}
            </Link>
          )}
          {photo.url && (
            <a href={photo.url} target="_blank" rel="noreferrer" className="hover:underline">
              {p.original}
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

/** Tab and Shift+Tab go round the controls of a modal window instead of the page under it. */
function keepFocusIn(root: HTMLElement | null, e: KeyboardEvent) {
  if (!root) return;
  const controls = [...root.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")];
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (!first || !last) return;
  const inside = root.contains(document.activeElement);
  if (e.shiftKey && (document.activeElement === first || !inside)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
    e.preventDefault();
    first.focus();
  }
}
