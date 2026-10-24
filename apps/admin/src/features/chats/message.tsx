import { useState } from "react";
import { DeleteIcon, RefreshIcon, ReplyIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import {
  type ChatDetails,
  type ChatMessage,
  type ChatReply,
  messageBody,
  type PendingMessage,
  personName,
  readMark,
  readMarkText,
  timeOf,
} from "@/lib/chat";
import { cn } from "@/lib/utils";
import { Attachments, LocalAttachments } from "./attachments";
import { EntityCard } from "./entity-card";

/** The quoted message of a reply: who wrote it and its text. */
export function Quote({ reply, own }: { reply: ChatReply; own?: boolean }) {
  const t = useT().chats;
  return (
    <div
      className={cn(
        "mb-1 border-l-2 pl-2 text-sm",
        own ? "border-primary-foreground" : "border-link text-muted-foreground",
      )}
    >
      <span className="font-medium">{personName(reply.author)}</span>
      <span className="line-clamp-2">{reply.deleted ? t.deleted : reply.text}</span>
    </div>
  );
}

function Bubble({
  own,
  children,
  label,
}: {
  own: boolean;
  children: React.ReactNode;
  label: string;
}) {
  return (
    <article
      aria-label={label}
      className={cn(
        "max-w-[min(32rem,85%)] rounded-2xl px-3 py-2 text-sm",
        own
          ? "rounded-br-sm bg-primary text-primary-foreground"
          : "rounded-bl-sm border bg-card text-card-foreground",
      )}
    >
      {children}
    </article>
  );
}

const Text = ({ text }: { text: string }) =>
  text ? <p className="break-words whitespace-pre-wrap">{text}</p> : null;

/** A message of the history: own on the right with its read mark, others' on the left. */
export function MessageItem({
  message,
  projectId,
  chat,
  me,
  canWrite,
  onReply,
  onDelete,
}: {
  message: ChatMessage;
  projectId: string;
  chat: ChatDetails;
  me: string;
  canWrite: boolean;
  onReply: (message: ChatMessage) => void;
  onDelete: (message: ChatMessage) => Promise<void>;
}) {
  const { chats: t, common } = useT();
  const [confirming, setConfirming] = useState(false);
  const own = message.author.id === me;
  const author = personName(message.author);
  const deleted = message.deleted_at !== null;
  return (
    <div className={cn("group flex flex-col gap-1", own ? "items-end" : "items-start")}>
      <div className={cn("flex items-end gap-1", own && "flex-row-reverse")}>
        <Bubble
          own={own}
          label={
            own ? t.youSaid(messageBody(message)) : t.someoneSaid(author, messageBody(message))
          }
        >
          {!own && chat.kind !== "direct" && <p className="mb-0.5 font-medium">{author}</p>}
          {deleted ? (
            <p className={cn("italic", !own && "text-muted-foreground")}>{t.deleted}</p>
          ) : (
            <>
              {message.reply_to && <Quote reply={message.reply_to} own={own} />}
              <Text text={message.text} />
              {message.entity && (
                <EntityCard projectId={projectId} entity={message.entity} className="mt-1.5" />
              )}
              <Attachments
                projectId={projectId}
                chatId={message.chat_id}
                attachments={message.attachments}
              />
            </>
          )}
          <p className="mt-0.5 text-right text-xs">
            {timeOf(message.created_at)}
            {own && !deleted && ` · ${readMarkText(readMark(message, chat))}`}
          </p>
        </Bubble>
        {!deleted && (
          <div className="flex opacity-0 group-hover:opacity-100 focus-within:opacity-100">
            {canWrite && (
              <Button
                variant="ghost"
                size="sm"
                className="px-2"
                aria-label={t.reply}
                title={t.reply}
                onClick={() => onReply(message)}
              >
                <ReplyIcon className="size-4" />
              </Button>
            )}
            {own && (
              <Button
                variant="ghost"
                size="sm"
                className="px-2"
                aria-label={t.delete}
                title={t.delete}
                onClick={() => setConfirming(true)}
              >
                <DeleteIcon className="size-4" />
              </Button>
            )}
          </div>
        )}
      </div>
      {confirming && (
        <fieldset aria-label={t.delete} className="flex items-center gap-2 text-sm">
          <span>{t.deleteConfirm}</span>
          <Button
            size="sm"
            onClick={() => void onDelete(message).finally(() => setConfirming(false))}
          >
            {t.delete}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
            {common.cancel}
          </Button>
        </fieldset>
      )}
    </div>
  );
}

/** A message on its way: «Sending…», then «Not sent» with «Retry». */
export function PendingItem({
  message,
  projectId,
  onRetry,
}: {
  message: PendingMessage;
  projectId: string;
  onRetry: (message: PendingMessage) => void;
}) {
  const t = useT().chats;
  return (
    <div className="flex flex-col items-end gap-1">
      <Bubble own label={t.youSaid(messageBody(message))}>
        {message.reply_to && <Quote reply={message.reply_to} own />}
        <Text text={message.text} />
        {message.entity && (
          <EntityCard projectId={projectId} entity={message.entity} className="mt-1.5" />
        )}
        {message.attachments.length > 0 && (
          <div className="mt-1.5">
            <LocalAttachments attachments={message.attachments} />
          </div>
        )}
        <p className="mt-0.5 text-right text-xs">
          {message.status === "sending" ? t.sending : t.notSent}
        </p>
      </Bubble>
      {message.status === "failed" && (
        <div className="flex items-center gap-2 text-sm">
          {message.error && <span className="text-destructive">{message.error}</span>}
          <Button size="sm" variant="outline" onClick={() => onRetry(message)}>
            <RefreshIcon className="size-4" />
            {t.retry}
          </Button>
        </div>
      )}
    </div>
  );
}
