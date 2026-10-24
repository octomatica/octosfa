import { useState } from "react";
import { RemoveIcon, SendIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { type ChatEntity, type ChatMessage, personName } from "@/lib/chat";
import { EntityCard } from "./entity-card";

/** Up to this many characters in a message (ADR-0100 п. 3). */
export const MAX_TEXT = 4000;

/**
 * The input under a chat: the quoted message of a reply, the card from «Send to chat», the text.
 * Enter sends, Shift+Enter starts a new line.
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
  onSend: (text: string) => void;
}) {
  const t = useT().chats;
  const [text, setText] = useState("");
  const tooLong = text.length > MAX_TEXT;
  const ready = !tooLong && (text.trim() !== "" || card !== undefined);
  const send = () => {
    if (!ready) return;
    onSend(text.trim());
    setText("");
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
      <div className="flex items-end gap-2">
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
    </div>
  );
}
