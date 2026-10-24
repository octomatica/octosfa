import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { ChatsIcon } from "@/components/icons";
import { ChatList } from "@/features/chats/chat-list";
import { ChatView } from "@/features/chats/chat-view";
import { MembersPanel } from "@/features/chats/members";
import { NewChat } from "@/features/chats/new-chat";
import { useChat, useChatList } from "@/features/chats/queries";
import { useT } from "@/i18n";
import { canUseChats } from "@/lib/access";
import { useApi } from "@/lib/api-context";
import { messengerUnavailable, type PendingMessage, parseCard } from "@/lib/chat";
import { LoadState } from "./app-layout";

const FROM = "/app/projects/$projectId/chats";

/**
 * «Chats» of a project (task M.8, ADR-0100 п. 9, ADR-0108): the list and the open chat side by side,
 * «New chat» and the members of a group in place of or next to the chat. The open chat and a card
 * from «Send to chat» are in the URL (`?chat=`, `?card=`).
 */
export function ChatsPage() {
  const t = useT().chats;
  const { projectId } = useParams({ from: FROM });
  const search = useSearch({ from: FROM });
  const navigate = useNavigate();
  const user = useApi().session.get()?.user;
  const me = user?.id ?? "";
  const allowed = user !== undefined && canUseChats(user, projectId);
  const list = useChatList(projectId, allowed);
  const [panel, setPanel] = useState<"chat" | "new" | "members">("chat");
  const [pending, setPending] = useState<Record<string, PendingMessage[]>>({});
  const chatId = search.chat ?? "";
  const card = parseCard(search.card);
  const details = useChat(projectId, panel === "members" ? chatId : "");

  const go = (next: { chat?: string; card?: string }) =>
    void navigate({ to: "/projects/$projectId/chats", params: { projectId }, search: next });

  if (!allowed || messengerUnavailable(list.error))
    return <EmptyState icon={ChatsIcon}>{t.unavailable}</EmptyState>;
  if (!list.data) return <LoadState isPending={list.isPending} error={list.error} />;

  return (
    <div
      className={`grid h-[calc(100svh-6.5rem)] overflow-hidden rounded-lg border ${
        panel === "members"
          ? "grid-cols-[16rem_minmax(0,1fr)_15rem]"
          : "grid-cols-[18rem_minmax(0,1fr)]"
      }`}
    >
      <ChatList
        chats={list.data.chats}
        me={me}
        selected={chatId || undefined}
        onSelect={(id) => {
          setPanel("chat");
          go({ chat: id, ...(card ? { card: search.card } : {}) });
        }}
        onNew={() => setPanel("new")}
      />
      {panel === "new" ? (
        <NewChat
          projectId={projectId}
          onCancel={() => setPanel("chat")}
          onOpened={(id) => {
            setPanel("chat");
            go({ chat: id, ...(card ? { card: search.card } : {}) });
          }}
        />
      ) : chatId ? (
        <ChatView
          key={chatId}
          projectId={projectId}
          chatId={chatId}
          me={me}
          card={card}
          onCardUsed={() => go({ chat: chatId })}
          onMembers={() => setPanel(panel === "members" ? "chat" : "members")}
          pending={pending[chatId] ?? []}
          setPending={(update) =>
            setPending((all) => ({ ...all, [chatId]: update(all[chatId] ?? []) }))
          }
        />
      ) : (
        <div className="grid place-items-center p-6 text-sm text-muted-foreground">
          <p>{card ? t.sendToChatHint : t.choose}</p>
        </div>
      )}
      {panel === "members" && details.data && (
        <MembersPanel
          projectId={projectId}
          chat={details.data}
          me={me}
          onClose={() => setPanel("chat")}
          onLeft={() => {
            setPanel("chat");
            go({});
          }}
        />
      )}
    </div>
  );
}
