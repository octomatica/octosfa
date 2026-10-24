import { useMemo, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { AddIcon, AnnouncementsIcon, ChatsIcon, NoMatchIcon, UsersIcon } from "@/components/icons";
import { SearchInput } from "@/components/search-input";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { type Chat, chatTitle, initials, listTime, previewText } from "@/lib/chat";
import { cn } from "@/lib/utils";

/** The round picture of a chat: the megaphone, people for a team or group, initials for a person. */
export function ChatAvatar({ chat, title }: { chat: Pick<Chat, "kind">; title: string }) {
  const base = "flex size-9 shrink-0 items-center justify-center rounded-full";
  if (chat.kind === "announcements")
    return (
      <span className={cn(base, "bg-primary text-primary-foreground")}>
        <AnnouncementsIcon className="size-4" />
      </span>
    );
  if (chat.kind === "team" || chat.kind === "group")
    return (
      <span className={cn(base, "bg-secondary text-secondary-foreground")}>
        <UsersIcon className="size-4" />
      </span>
    );
  return (
    <span
      aria-hidden="true"
      className={cn(base, "bg-muted text-xs font-semibold text-muted-foreground")}
    >
      {initials(title)}
    </span>
  );
}

/** The left column: «New chat», the search and the chats, the latest message first. */
export function ChatList({
  chats,
  me,
  selected,
  onSelect,
  onNew,
}: {
  chats: Chat[];
  me: string;
  selected: string | undefined;
  onSelect: (chatId: string) => void;
  onNew: () => void;
}) {
  const t = useT().chats;
  const [search, setSearch] = useState("");
  const now = new Date();
  const named = useMemo(
    () => chats.map((c) => ({ chat: c, title: chatTitle(c, me) })),
    [chats, me],
  );
  const q = search.trim().toLowerCase();
  const shown = q ? named.filter((c) => c.title.toLowerCase().includes(q)) : named;
  return (
    <section aria-label={t.list} className="flex min-h-0 flex-col border-r">
      <div className="grid gap-2 border-b p-3">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-xl font-semibold">{t.title}</h1>
          <Button size="sm" onClick={onNew}>
            <AddIcon className="size-4" />
            {t.newChat}
          </Button>
        </div>
        <SearchInput
          aria-label={t.search}
          placeholder={t.search}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {chats.length === 0 ? (
          <div className="p-3">
            <EmptyState icon={ChatsIcon}>{t.noChats}</EmptyState>
          </div>
        ) : shown.length === 0 ? (
          <div className="p-3">
            <EmptyState icon={NoMatchIcon}>{t.noMatch}</EmptyState>
          </div>
        ) : (
          <ul>
            {shown.map(({ chat, title }) => {
              const active = chat.id === selected;
              return (
                <li key={chat.id}>
                  <button
                    type="button"
                    aria-current={active ? "true" : undefined}
                    onClick={() => onSelect(chat.id)}
                    className={cn(
                      "flex w-full gap-2.5 border-b px-3 py-2.5 text-left text-sm hover:bg-accent",
                      active && "bg-accent",
                    )}
                  >
                    <ChatAvatar chat={chat} title={title} />
                    <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-0.5">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate font-semibold">{title}</span>
                        {chat.last_message && (
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {listTime(chat.last_message.created_at, now)}
                          </span>
                        )}
                      </span>
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-muted-foreground">
                          {previewText(chat, me)}
                        </span>
                        {chat.unread_count > 0 && (
                          <>
                            <span
                              aria-hidden="true"
                              className="min-w-5 shrink-0 rounded-full bg-primary px-1.5 text-center text-xs font-semibold text-primary-foreground"
                            >
                              {chat.unread_count}
                            </span>
                            <span className="sr-only">{t.unread(chat.unread_count)}</span>
                          </>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
