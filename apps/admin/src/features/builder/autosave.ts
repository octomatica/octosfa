// Autosave of the builder draft (task 2.9, ADR-0028): a quiet moment after the last edit the
// document is saved with the revision it is based on. One save at a time; edits made meanwhile go
// with the next one. A conflict stops saving until the admin loads the current draft.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ConfigDraft } from "@/features/draft-outcome";

/** Delay after the last edit; tests make it short. */
export const autosave = { delayMs: 800 };

export type SaveStatus =
  | { kind: "saved" }
  | { kind: "pending" }
  | { kind: "saving" }
  | { kind: "error"; error: unknown }
  | { kind: "conflict"; error: unknown; mine: Record<string, unknown> };

type Save = (body: { revision: number; document: Record<string, unknown> }) => Promise<ConfigDraft>;

const isConflict = (err: unknown) =>
  typeof err === "object" &&
  err !== null &&
  (err as { status?: unknown }).status === 409 &&
  (err as { body?: { code?: unknown } }).body?.code === "draft_conflict";

export function useAutosave(initialRevision: number, save: Save) {
  const revision = useRef(initialRevision);
  const latest = useRef<Record<string, unknown> | null>(null);
  const inflight = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stopped = useRef(false);
  const saveRef = useRef(save);
  saveRef.current = save;
  const [status, setStatus] = useState<SaveStatus>({ kind: "saved" });

  /** Saves what is pending; `true` — nothing is left unsaved. */
  const run = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    while (inflight.current) await inflight.current;
    if (stopped.current) return false;
    const document = latest.current;
    if (!document) return true;
    latest.current = null;
    setStatus({ kind: "saving" });
    const request = saveRef.current({ revision: revision.current, document }).then(
      (draft) => {
        revision.current = draft.revision;
        if (!latest.current) setStatus({ kind: "saved" });
        return true;
      },
      (error: unknown) => {
        if (isConflict(error)) {
          stopped.current = true;
          setStatus({ kind: "conflict", error, mine: latest.current ?? document });
        } else {
          latest.current ??= document;
          setStatus({ kind: "error", error });
        }
        return false;
      },
    );
    inflight.current = request;
    const ok = await request;
    inflight.current = null;
    return ok && latest.current === null;
  }, []);

  /** A new document to save after the delay. */
  const schedule = useCallback(
    (document: Record<string, unknown>) => {
      latest.current = document;
      if (stopped.current) {
        // Not saved, but kept for «Download my file».
        setStatus((s) => (s.kind === "conflict" ? { ...s, mine: document } : s));
        return;
      }
      setStatus({ kind: "pending" });
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void run(), autosave.delayMs);
    },
    [run],
  );

  /** Saves now; the revision of the saved draft, or `undefined` if it could not be saved. */
  const flush = useCallback(async () => ((await run()) ? revision.current : undefined), [run]);

  // Leaving the builder saves what is pending.
  useEffect(
    () => () => {
      if (latest.current && !stopped.current) void run();
    },
    [run],
  );

  // Closing the tab with unsaved edits asks first.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (latest.current || inflight.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  return { status, schedule, flush, retry: run };
}
