import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { UsersIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import {
  type ChatDetails,
  type ChatEntity,
  type ChatMessage,
  chatTitle,
  dayKey,
  dayLabel,
  type LocalAttachment,
  type PendingMessage,
  sendErrorText,
} from "@/lib/chat";
import { ApiError, errorText } from "@/lib/errors";
import { LoadState } from "@/pages/app-layout";
import { ChatAvatar } from "./chat-list";
import { Composer } from "./composer";
import { MessageItem, PendingItem } from "./message";
import {
  useChat,
  useChatMessages,
  useDeleteMessage,
  useLoadOlder,
  useMarkRead,
  useSendMessage,
} from "./queries";

/** Why the user cannot write here, by kind of chat (ADR-0102 п. 3). */
function ReadOnlyNote({ chat }: { chat: ChatDetails }) {
  const t = useT().chats;
  const text =
    chat.kind === "announcements" ? t.readOnly : chat.kind === "direct" ? t.closed : t.archived;
  return (
    <p className="border-t bg-muted px-4 py-3 text-sm text-muted-foreground" role="note">
      {text}
    </p>
  );
}

/** The line under the name: how many members, and who keeps the members of a team or the channel. */
function subtitle(chat: ChatDetails, t: ReturnType<typeof useT>["chats"]): string {
  const count = t.members(chat.members.filter((m) => m.active).length);
  if (chat.kind === "team") return `${count} · ${t.teamNote}`;
  if (chat.kind === "announcements") return `${count} · ${t.announcementsNote}`;
  return count;
}

/**
 * Marks the chat read up to its last message while the tab is visible (ADR-0102 п. 7): the list,
 * the menu counter and the authors' «read by» follow.
 */
function useReadWhileOpen(projectId: string, chatId: string, lastSeq: number, readSeq: number) {
  const markRead = useMarkRead(projectId, chatId);
  const sent = useRef(readSeq);
  useEffect(() => {
    const mark = () => {
      if (document.visibilityState !== "visible") return;
      if (lastSeq <= Math.max(sent.current, readSeq)) return;
      const before = sent.current;
      sent.current = lastSeq;
      // Not marked: the next visit of the tab or the next message tries again.
      markRead.mutate(lastSeq, { onError: () => (sent.current = before) });
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [lastSeq, readSeq, markRead.mutate]);
}

/** The right column: the open chat with its history, pending messages and the input. */
export function ChatView({
  projectId,
  chatId,
  me,
  card,
  onCardUsed,
  onMembers,
  pending,
  setPending,
}: {
  projectId: string;
  chatId: string;
  me: string;
  /** A card from «Send to chat», waiting for the next message. */
  card: ChatEntity | undefined;
  onCardUsed: () => void;
  onMembers: () => void;
  /** Kept by the page: switching chats does not lose a message being sent or not sent. */
  pending: PendingMessage[];
  setPending: (update: (list: PendingMessage[]) => PendingMessage[]) => void;
}) {
  const t = useT().chats;
  const chat = useChat(projectId, chatId);
  const history = useChatMessages(projectId, chatId);
  const older = useLoadOlder(projectId, chatId);
  const send = useSendMessage(projectId, chatId);
  const remove = useDeleteMessage(projectId, chatId);
  const [replyTo, setReplyTo] = useState<ChatMessage | undefined>();
  const [deleteError, setDeleteError] = useState<string | undefined>();
  const messages = history.data?.messages ?? [];
  useReadWhileOpen(projectId, chatId, messages.at(-1)?.seq ?? 0, chat.data?.read_seq ?? 0);

  // Keep the newest message in view while the user is at the bottom; not while reading back.
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  });

  if (chat.error instanceof ApiError && chat.error.status === 404)
    return <p className="p-6 text-sm text-muted-foreground">{t.gone}</p>;
  if (!chat.data || !history.data)
    return (
      <div className="p-6">
        <LoadState
          isPending={chat.isPending || history.isPending}
          error={chat.error ?? history.error}
        />
      </div>
    );
  const details = chat.data;
  const title = chatTitle(details, me);

  async function deliver(message: PendingMessage) {
    setPending((list) => [
      ...list.filter((p) => p.id !== message.id),
      { ...message, status: "sending", error: undefined },
    ]);
    atBottom.current = true;
    try {
      await send.mutateAsync({
        ...message,
        uploaded: new Set(message.uploaded),
        onUploaded: (attachmentId) =>
          setPending((list) =>
            list.map((p) =>
              p.id === message.id ? { ...p, uploaded: [...p.uploaded, attachmentId] } : p,
            ),
          ),
      });
      setPending((list) => list.filter((p) => p.id !== message.id));
    } catch (err) {
      setPending((list) =>
        list.map((p) =>
          p.id === message.id ? { ...p, status: "failed", error: sendErrorText(err) } : p,
        ),
      );
    }
  }

  function compose(text: string, attachments: LocalAttachment[]) {
    const reply = replyTo && {
      id: replyTo.id,
      seq: replyTo.seq,
      author: replyTo.author,
      text: replyTo.text,
      deleted: false,
    };
    void deliver({
      id: crypto.randomUUID(),
      text,
      reply_to: reply ?? null,
      entity: card ?? null,
      attachments,
      uploaded: [],
      status: "sending",
    });
    setReplyTo(undefined);
    setDeleteError(undefined);
    if (card) onCardUsed();
  }

  async function deleteMessage(message: ChatMessage) {
    setDeleteError(undefined);
    try {
      await remove.mutateAsync(message.id);
    } catch (err) {
      setDeleteError(errorText(err));
    }
  }

  // Messages the server already has are not shown twice (an event may come before the answer).
  const known = new Set(messages.map((m) => m.id));
  const waiting = pending.filter((p) => !known.has(p.id));
  const now = new Date();
  const showMembers = details.kind === "group" || details.kind === "team";
  return (
    <section aria-label={title} className="flex min-h-0 flex-col bg-muted">
      <header className="flex items-center gap-3 border-b bg-background px-4 py-2.5">
        <ChatAvatar chat={details} title={title} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold">{title}</h2>
          <p className="truncate text-xs text-muted-foreground">{subtitle(details, t)}</p>
        </div>
        {showMembers && (
          <Button variant="outline" size="sm" onClick={onMembers}>
            <UsersIcon className="size-4" />
            {t.membersButton}
          </Button>
        )}
      </header>
      <div
        ref={scroller}
        role="log"
        aria-label={t.history}
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4"
      >
        {history.data.hasOlder && (
          <Button
            variant="ghost"
            size="sm"
            className="self-center"
            disabled={older.isPending}
            onClick={() => {
              atBottom.current = false;
              older.mutate();
            }}
          >
            {t.olderMessages}
          </Button>
        )}
        {messages.length === 0 && waiting.length === 0 && (
          <p className="m-auto text-sm text-muted-foreground">{t.noMessages}</p>
        )}
        {messages.map((m, i) => (
          <Fragment key={m.id}>
            {dayKey(m.created_at) !== dayKey(messages[i - 1]?.created_at ?? "") && (
              <p className="self-center rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">
                {dayLabel(m.created_at, now)}
              </p>
            )}
            <MessageItem
              message={m}
              projectId={projectId}
              chat={details}
              me={me}
              canWrite={details.can_write}
              onReply={setReplyTo}
              onDelete={deleteMessage}
            />
          </Fragment>
        ))}
        {waiting.map((p) => (
          <PendingItem key={p.id} message={p} projectId={projectId} onRetry={deliver} />
        ))}
        {deleteError && <p className="text-sm text-destructive">{deleteError}</p>}
      </div>
      {details.can_write ? (
        <Composer
          projectId={projectId}
          replyTo={replyTo}
          card={card}
          onCancelReply={() => setReplyTo(undefined)}
          onRemoveCard={onCardUsed}
          onSend={compose}
        />
      ) : (
        <ReadOnlyNote chat={details} />
      )}
    </section>
  );
}
