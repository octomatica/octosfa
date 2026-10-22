// Exports in the admin app (task 5.9, ADR-0074, decision В3 of the owner): «Excel» on a report and
// «Download photos» on the photo report start an export in the background; a window shows its
// progress and «Download» when it is ready, and can be closed — the file stays in «Exports» of the
// header for 7 days.
import type { components } from "@sfa/api-client";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useCreateExport, useDownloadExport, useExport, useExports } from "@/features/queries";
import { errorText } from "@/lib/errors";
import {
  failureText,
  type ReportExport,
  readyCount,
  startDownload,
  stateText,
} from "@/lib/exports";

type CreateExport = components["schemas"]["CreateExportRequest"];

/** How the file reaches the user; tests replace it. */
export type Downloader = (url: string) => void;

/** A button that starts an export and opens its window. */
export function ExportButton({
  projectId,
  label,
  request,
  download = startDownload,
}: {
  projectId: string;
  label: string;
  /** What to export, built when the button is pressed (the screen's filters of that moment). */
  request: () => CreateExport;
  download?: Downloader;
}) {
  const create = useCreateExport(projectId);
  const [open, setOpen] = useState<string | undefined>();
  return (
    <div className="grid justify-items-end gap-1">
      <Button
        variant="outline"
        size="sm"
        disabled={create.isPending}
        onClick={() =>
          create.mutate(request(), {
            onSuccess: (created) => setOpen(created.id),
          })
        }
      >
        {create.isPending ? "Starting…" : label}
      </Button>
      {create.error && (
        <p role="alert" className="max-w-xs text-right text-sm text-destructive">
          {errorText(create.error)}
        </p>
      )}
      {open && (
        <ExportDialog
          projectId={projectId}
          exportId={open}
          download={download}
          onClose={() => setOpen(undefined)}
        />
      )}
    </div>
  );
}

/** «Preparing the file…» with progress; «Download» when ready; closes any time. */
export function ExportDialog({
  projectId,
  exportId,
  onClose,
  download = startDownload,
}: {
  projectId: string;
  exportId: string;
  onClose: () => void;
  download?: Downloader;
}) {
  const titleId = useId();
  const state = useExport(projectId, exportId);
  const e = state.data;
  const title =
    e?.status === "done"
      ? "The file is ready"
      : e?.status === "failed"
        ? "The file could not be prepared"
        : "Preparing the file…";
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="grid w-full max-w-md gap-4 rounded-lg border bg-background p-6 text-left shadow-lg"
      >
        <h2 id={titleId} className="text-lg font-semibold">
          {title}
        </h2>
        {e && <p className="text-sm font-medium">{e.file_name}</p>}
        {state.error && (
          <p role="alert" className="text-sm text-destructive">
            {errorText(state.error)}
          </p>
        )}
        {e && (e.status === "queued" || e.status === "running") && <Progress value={e} />}
        {e?.status === "failed" && (
          <p role="alert" className="text-sm text-destructive">
            {failureText(e.error)}
          </p>
        )}
        {e?.status === "done" && <p className="text-sm text-muted-foreground">{stateText(e)}</p>}
        <p className="text-xs text-muted-foreground">
          You can close this window: the file stays in Exports at the top of the page for 7 days.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {e?.status === "done" && (
            <DownloadButton projectId={projectId} exportId={e.id} download={download} />
          )}
        </div>
      </div>
    </div>
  );
}

function Progress({ value: e }: { value: ReportExport }) {
  return (
    <div className="grid gap-1">
      <div
        role="progressbar"
        aria-label="Progress"
        aria-valuemin={0}
        aria-valuemax={100}
        {...(e.progress === null ? {} : { "aria-valuenow": e.progress })}
        className="h-2 overflow-hidden rounded bg-muted"
      >
        <div
          className={
            e.progress === null ? "h-full w-1/3 animate-pulse bg-primary" : "h-full bg-primary"
          }
          style={e.progress === null ? undefined : { width: `${e.progress}%` }}
        />
      </div>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {stateText(e)}
      </p>
    </div>
  );
}

function DownloadButton({
  projectId,
  exportId,
  download,
  variant = "default",
}: {
  projectId: string;
  exportId: string;
  download: Downloader;
  variant?: "default" | "outline";
}) {
  const link = useDownloadExport(projectId);
  return (
    <>
      <Button
        size={variant === "outline" ? "sm" : "default"}
        variant={variant}
        disabled={link.isPending}
        onClick={() => link.mutate(exportId, { onSuccess: (l) => download(l.url) })}
      >
        Download
      </Button>
      {link.error && (
        <span role="alert" className="text-sm text-destructive">
          {errorText(link.error)}
        </span>
      )}
    </>
  );
}

/** «Exports» of the header: the number of ready files not yet downloaded, the list of 7 days. */
export function ExportsMenu({
  projectId,
  download = startDownload,
}: {
  projectId: string;
  download?: Downloader;
}) {
  const exports = useExports(projectId);
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  const list = exports.data ?? [];
  const ready = readyCount(list);
  return (
    <div ref={box} className="relative">
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={ready > 0 ? `Exports, ${ready} ready` : "Exports"}
        onClick={() => setOpen((v) => !v)}
      >
        <DownloadIcon />
        Exports
        {ready > 0 && (
          <span className="ml-1 rounded-full bg-primary px-1.5 text-xs text-primary-foreground">
            {ready}
          </span>
        )}
      </Button>
      {open && (
        <section
          id={panelId}
          aria-label="Exports"
          className="absolute right-0 z-40 mt-2 grid w-96 gap-2 rounded-md border bg-background p-3 shadow-lg"
        >
          <p className="text-xs text-muted-foreground">
            Your files of the last 7 days. A download link works for 24 hours.
          </p>
          {exports.error && (
            <p role="alert" className="text-sm text-destructive">
              {errorText(exports.error)}
            </p>
          )}
          {exports.data && list.length === 0 && (
            <p className="text-sm text-muted-foreground">No exports yet.</p>
          )}
          <ul className="grid gap-2">
            {list.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-2 text-sm">
                <div className="grid min-w-0">
                  <span className="truncate font-medium">{e.file_name}</span>
                  <span
                    className={
                      e.status === "failed"
                        ? "text-xs text-destructive"
                        : "text-xs text-muted-foreground"
                    }
                  >
                    {e.status === "failed" ? failureText(e.error) : stateText(e)}
                  </span>
                </div>
                {e.status === "done" && (
                  <DownloadButton
                    projectId={projectId}
                    exportId={e.id}
                    download={download}
                    variant="outline"
                  />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function DownloadIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-4"
      fill="none"
      stroke="currentColor"
    >
      <path strokeWidth="2" strokeLinecap="round" d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" />
    </svg>
  );
}
