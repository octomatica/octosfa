import { useRef, useState } from "react";
import { AttachIcon, RemoveIcon, SendIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import {
  ACCEPT,
  type ChatEntity,
  type ChatMessage,
  type LocalAttachment,
  MAX_ATTACHMENTS,
  personName,
  toAttachment,
} from "@/lib/chat";
import { LocalAttachments } from "./attachments";
import { EntityCard } from "./entity-card";

/** Up to this many characters in a message (ADR-0100 п. 3). */
export const MAX_TEXT = 4000;

/**
 * The input under a chat: the quoted message of a reply, the card from «Send to chat», photos and
 * files (ADR-0106 п. 4), the text. Enter sends, Shift+Enter starts a new line.
 */
export function Composer({
  projectId,
  replyTo,
  card,
  onCancelReply,
  onRemoveCard,
  onSend,
}: {
  projectId: string;
  replyTo: ChatMessage | undefined;
  card: ChatEntity | undefined;
  onCancelReply: () => void;
  onRemoveCard: () => void;
  onSend: (text: string, attachments: LocalAttachment[]) => void;
}) {
  const t = useT().chats;
  const [text, setText] = useState("");
  const [files, setFiles] = useState<LocalAttachment[]>([]);
  const [fileErrors, setFileErrors] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const tooLong = text.length > MAX_TEXT;
  const ready = !tooLong && (text.trim() !== "" || card !== undefined || files.length > 0);
  const send = () => {
    if (!ready) return;
    onSend(text.trim(), files);
    setText("");
    setFiles([]);
    setFileErrors([]);
  };
  const choose = (chosen: FileList | null) => {
    const errors: string[] = [];
    const added: LocalAttachment[] = [];
    for (const file of Array.from(chosen ?? [])) {
      const result = toAttachment(file);
      if ("error" in result) errors.push(result.error);
      else added.push(result.attachment);
    }
    const room = MAX_ATTACHMENTS - files.length;
    if (added.length > room) errors.push(t.tooManyAttachments(MAX_ATTACHMENTS));
    setFiles([...files, ...added.slice(0, Math.max(room, 0))]);
    setFileErrors(errors);
  };
  return (
    <div className="grid gap-2 border-t bg-background px-4 py-3">
      {replyTo && (
        <div className="flex items-start gap-2 border-l-2 border-link pl-2 text-sm">
          <div className="min-w-0 flex-1">
            <p className="font-medium">{t.replyTo(personName(replyTo.author))}</p>
            <p className="truncate text-muted-foreground">{replyTo.text}</p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="px-2"
            aria-label={t.cancelReply}
            title={t.cancelReply}
            onClick={onCancelReply}
          >
            <RemoveIcon className="size-4" />
          </Button>
        </div>
      )}
      {card && (
        <div className="flex items-start gap-2">
          <EntityCard projectId={projectId} entity={card} className="max-w-sm flex-1" />
          <Button
            variant="ghost"
            size="sm"
            className="px-2"
            aria-label={t.removeCard}
            title={t.removeCard}
            onClick={onRemoveCard}
          >
            <RemoveIcon className="size-4" />
          </Button>
        </div>
      )}
      <LocalAttachments
        attachments={files}
        removeLabel={t.removeAttachment}
        onRemove={(id) => {
          setFiles(files.filter((f) => f.id !== id));
          setFileErrors([]);
        }}
      />
      <div className="flex items-end gap-2">
        <input
          ref={input}
          type="file"
          multiple
          accept={ACCEPT}
          className="hidden"
          aria-label={t.attach}
          onChange={(e) => {
            choose(e.target.files);
            e.target.value = "";
          }}
        />
        <Button
          variant="ghost"
          className="px-2"
          aria-label={t.attach}
          title={t.attachHint}
          disabled={files.length >= MAX_ATTACHMENTS}
          onClick={() => input.current?.click()}
        >
          <AttachIcon className="size-4" />
        </Button>
        <textarea
          aria-label={t.message}
          placeholder={t.placeholder}
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          aria-invalid={tooLong || undefined}
          className="min-h-10 flex-1 resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <Button disabled={!ready} onClick={send}>
          <SendIcon className="size-4" />
          {t.send}
        </Button>
      </div>
      {tooLong && <p className="text-sm text-destructive">{t.tooLong(MAX_TEXT)}</p>}
      {fileErrors.map((error, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: two files may be refused with the same text
        <p key={i} className="text-sm text-destructive">
          {error}
        </p>
      ))}
    </div>
  );
}
