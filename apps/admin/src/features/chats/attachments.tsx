import { useEffect, useState } from "react";
import { AttachmentFileIcon, DownloadIcon, PhotosIcon, RemoveIcon } from "@/components/icons";
import { useT } from "@/i18n";
import { type ChatAttachment, fileSize, type LocalAttachment, linksFresh } from "@/lib/chat";
import { cn } from "@/lib/utils";
import { useAttachmentLinks } from "./queries";

/**
 * Working links of an attachment: those of the history while fresh, then read again by the
 * attachment's id (ADR-0106 п. 6: a link lives 15 minutes, the history is read once). Half a
 * minute before the links in use expire they are read again; until the new ones come the old
 * ones still work.
 */
function useLinks(projectId: string, chatId: string, a: ChatAttachment) {
  const [now, setNow] = useState(Date.now);
  const historyFresh = linksFresh(a, now);
  const again = useAttachmentLinks(projectId, chatId, a.id, !a.deleted && !historyFresh);
  const inUse = historyFresh ? a : again.data;
  const expiresAt = inUse?.links_expire_at;
  const { refetch } = again;
  useEffect(() => {
    if (!expiresAt) return;
    const wait = Date.parse(expiresAt) - Date.now() - 30_000;
    const timer = setTimeout(
      () => {
        setNow(Date.now());
        if (!historyFresh) void refetch();
      },
      Math.max(wait, 0),
    );
    return () => clearTimeout(timer);
  }, [expiresAt, historyFresh, refetch]);
  const working = (l: ChatAttachment | undefined) =>
    l?.url && l.links_expire_at && Date.parse(l.links_expire_at) > now ? l : undefined;
  return working(again.data) ?? working(a);
}

function Photo({
  projectId,
  chatId,
  attachment,
}: {
  projectId: string;
  chatId: string;
  attachment: ChatAttachment;
}) {
  const t = useT().chats;
  const links = useLinks(projectId, chatId, attachment);
  // A shown picture keeps its address: a new signed link would download the same preview again.
  const [shown, setShown] = useState<string>();
  const box = "aspect-square w-full rounded-md bg-muted";
  if (attachment.deleted)
    return (
      <p
        className={cn(box, "grid place-items-center p-1 text-center text-xs text-muted-foreground")}
      >
        {t.attachmentGone}
      </p>
    );
  if (!links?.url) return <div className={box} />;
  return (
    <a
      href={links.url}
      target="_blank"
      rel="noreferrer"
      aria-label={t.openPhoto(attachment.file_name)}
    >
      <img
        src={shown ?? links.preview_url ?? links.url}
        alt=""
        onLoad={(e) => setShown(e.currentTarget.getAttribute("src") ?? undefined)}
        className={cn(box, "object-cover")}
      />
    </a>
  );
}

function File({
  projectId,
  chatId,
  attachment,
}: {
  projectId: string;
  chatId: string;
  attachment: ChatAttachment;
}) {
  const t = useT().chats;
  const links = useLinks(projectId, chatId, attachment);
  return (
    <div className="flex items-center gap-2 rounded-md border px-2 py-1.5">
      <AttachmentFileIcon className="size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="truncate">{attachment.file_name}</p>
        <p className="text-xs opacity-80">
          {attachment.deleted ? t.attachmentGone : fileSize(attachment.size_bytes)}
        </p>
      </div>
      {links?.url && (
        <a
          href={links.url}
          aria-label={t.download(attachment.file_name)}
          title={t.download(attachment.file_name)}
          className="rounded-md p-1 hover:bg-accent hover:text-accent-foreground"
        >
          <DownloadIcon className="size-4" />
        </a>
      )}
    </div>
  );
}

/** Photos and files of a message: photos as previews opening the original, files to download. */
export function Attachments({
  projectId,
  chatId,
  attachments,
}: {
  projectId: string;
  chatId: string;
  attachments: readonly ChatAttachment[];
}) {
  if (attachments.length === 0) return null;
  const photos = attachments.filter((a) => a.kind === "photo");
  const files = attachments.filter((a) => a.kind === "file");
  return (
    <div className="mt-1.5 grid gap-1.5">
      {photos.length > 0 && (
        <div className={cn("grid gap-1", photos.length === 1 ? "grid-cols-1" : "grid-cols-3")}>
          {photos.map((a) => (
            <Photo key={a.id} projectId={projectId} chatId={chatId} attachment={a} />
          ))}
        </div>
      )}
      {files.map((a) => (
        <File key={a.id} projectId={projectId} chatId={chatId} attachment={a} />
      ))}
    </div>
  );
}

/** Photos and files chosen for a message, by name: in the input and under a message on its way. */
export function LocalAttachments({
  attachments,
  onRemove,
  removeLabel,
}: {
  attachments: readonly LocalAttachment[];
  onRemove?: (id: string) => void;
  removeLabel?: (name: string) => string;
}) {
  const t = useT().chats;
  if (attachments.length === 0) return null;
  return (
    <ul aria-label={t.attachments} className="flex flex-wrap gap-1.5">
      {attachments.map((a) => (
        <li
          key={a.id}
          className="flex max-w-56 items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
        >
          {a.kind === "photo" ? (
            <PhotosIcon className="size-4 shrink-0" />
          ) : (
            <AttachmentFileIcon className="size-4 shrink-0" />
          )}
          <span className="truncate">{a.file_name}</span>
          <span className="shrink-0 opacity-80">{fileSize(a.size_bytes)}</span>
          {onRemove && removeLabel && (
            <button
              type="button"
              aria-label={removeLabel(a.file_name)}
              title={removeLabel(a.file_name)}
              className="shrink-0 rounded-sm px-1 hover:bg-accent hover:text-accent-foreground"
              onClick={() => onRemove(a.id)}
            >
              <RemoveIcon className="size-4" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
