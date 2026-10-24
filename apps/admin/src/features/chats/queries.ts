// Server state of the messenger screen (task M.8, ADR-0102, ADR-0108): the chat list, a chat with
// its members, its history page by page, contacts. REST is the source of truth: realtime events
// only say which of these to read again (`syncChats`).
import type { AdminClient } from "@sfa/api-client";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "@/lib/api-context";
import {
  type ChatDetails,
  type ChatEntity,
  type ChatMessage,
  type ChatReply,
  contiguousEnd,
  type LocalAttachment,
  mergeMessages,
  messengerUnavailable,
} from "@/lib/chat";
import { ApiError, unwrap } from "@/lib/errors";
import { fileBase64 } from "@/lib/outlet-file";

export const chatKeys = {
  list: (projectId: string) => ["projects", projectId, "chat-list"] as const,
  chat: (projectId: string, chatId: string) => ["projects", projectId, "chat", chatId] as const,
  messages: (projectId: string, chatId: string) =>
    ["projects", projectId, "chat-messages", chatId] as const,
  allMessages: (projectId: string) => ["projects", projectId, "chat-messages"] as const,
  attachment: (projectId: string, attachmentId: string) =>
    ["projects", projectId, "chat-attachment", attachmentId] as const,
  contacts: (projectId: string) => ["projects", projectId, "chat-contacts"] as const,
};

/** The history of a chat as loaded so far: the latest page, then older ones on request. */
export interface History {
  messages: ChatMessage[];
  /** Older messages remain on the server. */
  hasOlder: boolean;
}

/** One page of the history, as many as the API gives at once (ADR-0102 п. 1). */
export const PAGE = 50;
const MAX_PAGE = 200;

/** 403 (messenger off, a role without chats) and 404 are answers, not failures to retry. */
const retryUnlessRefused = (count: number, err: Error) =>
  !(err instanceof ApiError && (err.status === 403 || err.status === 404)) && count < 1;

/** A fallback for a lost connection: the list is read again this often while the tab is open. */
export const LIST_REFRESH_MS = 60_000;

/**
 * The user's chats with unread counters; `enabled: false` — a role without chats does not ask.
 * 403 means the messenger is off or not for this user: the menu hides «Chats».
 */
export function useChatList(projectId: string, enabled = true) {
  const { client } = useApi();
  return useQuery({
    enabled,
    queryKey: chatKeys.list(projectId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/chats", {
          params: { path: { projectId } },
        }),
      ),
    retry: retryUnlessRefused,
    refetchInterval: (query) => (messengerUnavailable(query.state.error) ? false : LIST_REFRESH_MS),
  });
}

/**
 * The chat list while the messenger is open to the user: `undefined` before the first answer and
 * after a 403 (turned off meanwhile). A failed refresh keeps the last list: the network is not a 403.
 */
export function useAvailableChats(projectId: string, enabled = true) {
  const list = useChatList(projectId, enabled);
  return messengerUnavailable(list.error) ? undefined : list.data;
}

export function useChat(projectId: string, chatId: string) {
  const { client } = useApi();
  return useQuery({
    enabled: chatId !== "",
    queryKey: chatKeys.chat(projectId, chatId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/chats/{chatId}", {
          params: { path: { projectId, chatId } },
        }),
      ),
    retry: retryUnlessRefused,
  });
}

async function historyPage(
  client: AdminClient,
  projectId: string,
  chatId: string,
  query: { before?: number; after?: number; limit: number },
) {
  return unwrap(
    await client.GET("/api/admin/v1/projects/{projectId}/chats/{chatId}/messages", {
      params: { path: { projectId, chatId }, query },
    }),
  );
}

/**
 * The loaded history of a chat. Read once on opening; later only merged into: newer messages by
 * `catchUp`, older by `loadOlder` — so events never drop the pages the user scrolled back to.
 */
export function useChatMessages(projectId: string, chatId: string) {
  const { client } = useApi();
  return useQuery({
    enabled: chatId !== "",
    queryKey: chatKeys.messages(projectId, chatId),
    queryFn: async (): Promise<History> => {
      const page = await historyPage(client, projectId, chatId, { limit: PAGE });
      return { messages: page.messages, hasOlder: page.has_more };
    },
    staleTime: Number.POSITIVE_INFINITY,
    retry: retryUnlessRefused,
  });
}

const merge =
  (queryClient: QueryClient, projectId: string, chatId: string) =>
  (incoming: readonly ChatMessage[], hasOlder?: boolean) =>
    queryClient.setQueryData<History>(chatKeys.messages(projectId, chatId), (old) =>
      old
        ? {
            messages: mergeMessages(old.messages, incoming),
            hasOlder: hasOlder ?? old.hasOlder,
          }
        : old,
    );

/** Reads the messages after `after` page by page and merges them into a loaded history. */
async function readAfter(
  client: AdminClient,
  queryClient: QueryClient,
  projectId: string,
  chatId: string,
  after: number,
) {
  const put = merge(queryClient, projectId, chatId);
  let from = after;
  for (;;) {
    const page = await historyPage(client, projectId, chatId, { after: from, limit: MAX_PAGE });
    put(page.messages);
    const last = page.messages.at(-1);
    if (!page.has_more || !last) return;
    from = last.seq;
  }
}

/**
 * What realtime events and reconnects ask of the screens (ADR-0108 п. 3): every event — read the
 * list again; a new message — the newer messages of a loaded chat; a deleted one — that message;
 * `chat.read` and `chat.changed` — the chat with its members; `ready` after a reconnect — the whole
 * loaded part of every loaded chat, deleted messages included.
 */
export function chatSync(client: AdminClient, queryClient: QueryClient, projectId: string) {
  const loaded = (chatId: string) =>
    queryClient.getQueryData<History>(chatKeys.messages(projectId, chatId));
  const list = () => queryClient.invalidateQueries({ queryKey: chatKeys.list(projectId) });
  const chat = (chatId: string) =>
    queryClient.invalidateQueries({ queryKey: chatKeys.chat(projectId, chatId) });
  const refetchIfLoading = async (chatId: string) => {
    const key = chatKeys.messages(projectId, chatId);
    if (queryClient.getQueryState(key)?.fetchStatus === "fetching")
      await queryClient.invalidateQueries({ queryKey: key, exact: true });
  };
  return {
    async created(chatId: string, seq: number) {
      void list();
      const history = loaded(chatId);
      if (!history) {
        // The first page may have been read before this message: read it again.
        await refetchIfLoading(chatId);
        return;
      }
      // Up to the first gap, not the last number: a sent message merged from its answer may be
      // ahead of someone else's whose event comes later.
      const end = contiguousEnd(history.messages);
      if (seq > end) await readAfter(client, queryClient, projectId, chatId, end);
    },
    async deleted(chatId: string, seq: number) {
      void list();
      const history = loaded(chatId);
      if (!history) {
        await refetchIfLoading(chatId);
        return;
      }
      // Older than the loaded part: «Show earlier» reads it; merged here it would hide the gap.
      if (seq < (history.messages[0]?.seq ?? 0)) return;
      const end = contiguousEnd(history.messages);
      if (seq > end) {
        await readAfter(client, queryClient, projectId, chatId, end);
        return;
      }
      const page = await historyPage(client, projectId, chatId, { after: seq - 1, limit: 1 });
      merge(queryClient, projectId, chatId)(page.messages);
    },
    read(chatId: string) {
      void list();
      void chat(chatId);
    },
    changed(chatId: string) {
      void list();
      void chat(chatId);
    },
    /** After a (re)connect: anything may have been missed. */
    async ready() {
      void list();
      void queryClient.invalidateQueries({
        queryKey: ["projects", projectId, "chat"],
      });
      const histories = queryClient.getQueriesData<History>({
        queryKey: chatKeys.allMessages(projectId),
      });
      await Promise.all(
        histories.map(async ([key, history]) => {
          const chatId = key[3] as string;
          const first = history?.messages[0]?.seq;
          if (first === undefined) {
            await queryClient.invalidateQueries({ queryKey: key, exact: true });
            return;
          }
          await readAfter(client, queryClient, projectId, chatId, first - 1);
        }),
      );
    },
  };
}

export type ChatSync = ReturnType<typeof chatSync>;

/** Older messages of a loaded history. */
export function useLoadOlder(projectId: string, chatId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const history = queryClient.getQueryData<History>(chatKeys.messages(projectId, chatId));
      const first = history?.messages[0]?.seq;
      if (first === undefined) return;
      if (first <= 1) {
        merge(queryClient, projectId, chatId)([], false);
        return;
      }
      const page = await historyPage(client, projectId, chatId, { before: first, limit: PAGE });
      merge(queryClient, projectId, chatId)(page.messages, page.has_more);
    },
  });
}

export interface Outgoing {
  id: string;
  text: string;
  reply_to: ChatReply | null;
  entity: ChatEntity | null;
  attachments: LocalAttachment[];
  /** Attachments already uploaded by an earlier try: not sent again. */
  uploaded?: ReadonlySet<string>;
  onUploaded?: (attachmentId: string) => void;
}

/**
 * Sends a message by its own id: a repeat after a failure is the same message (ADR-0102 п. 5).
 * Its photos and files go first, one by one, each by its own id through the API (the bucket has no
 * CORS, ADR-0106 п. 3); the message names them in `attachment_ids`.
 */
export function useSendMessage(projectId: string, chatId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (m: Outgoing) => {
      for (const a of m.attachments) {
        if (m.uploaded?.has(a.id)) continue;
        unwrap(
          await client.PUT(
            "/api/admin/v1/projects/{projectId}/chats/{chatId}/attachments/{attachmentId}",
            {
              params: { path: { projectId, chatId, attachmentId: a.id } },
              body: {
                content_type: a.content_type,
                file_name: a.file_name,
                content_base64: await fileBase64(a.file),
              },
            },
          ),
        );
        m.onUploaded?.(a.id);
      }
      return unwrap(
        await client.PUT("/api/admin/v1/projects/{projectId}/chats/{chatId}/messages/{messageId}", {
          params: { path: { projectId, chatId, messageId: m.id } },
          body: {
            text: m.text,
            reply_to_id: m.reply_to?.id ?? null,
            entity: m.entity,
            attachment_ids: m.attachments.map((a) => a.id),
          },
        }),
      );
    },
    onSuccess: (message) => {
      void queryClient.invalidateQueries({ queryKey: chatKeys.list(projectId) });
      const history = queryClient.getQueryData<History>(chatKeys.messages(projectId, chatId));
      const end = history ? contiguousEnd(history.messages) : message.seq;
      merge(queryClient, projectId, chatId)([message]);
      // Messages of others numbered before this one and not read yet: read them now; a failure is
      // healed by the next event or reconnect.
      if (end < message.seq - 1)
        readAfter(client, queryClient, projectId, chatId, end).catch(() => undefined);
    },
  });
}

export function useDeleteMessage(projectId: string, chatId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (messageId: string) =>
      unwrap(
        await client.DELETE(
          "/api/admin/v1/projects/{projectId}/chats/{chatId}/messages/{messageId}",
          { params: { path: { projectId, chatId, messageId } } },
        ),
      ),
    onSuccess: (message) => {
      merge(queryClient, projectId, chatId)([message]);
      void queryClient.invalidateQueries({ queryKey: chatKeys.list(projectId) });
    },
  });
}

/** Marks the chat read up to `seq`; the list and the counter of the menu follow. */
export function useMarkRead(projectId: string, chatId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (seq: number) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/chats/{chatId}/read", {
          params: { path: { projectId, chatId } },
          body: { seq },
        }),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chatKeys.list(projectId) }),
  });
}

/** People the user may write to or put into a group (ADR-0100 п. 4). */
export function useChatContacts(projectId: string, enabled = true) {
  const { client } = useApi();
  return useQuery({
    enabled,
    queryKey: chatKeys.contacts(projectId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/chat-contacts", {
          params: { path: { projectId } },
        }),
      ),
  });
}

const putChat = (queryClient: QueryClient, projectId: string) => (chat: ChatDetails) => {
  queryClient.setQueryData(chatKeys.chat(projectId, chat.id), chat);
  void queryClient.invalidateQueries({ queryKey: chatKeys.list(projectId) });
  return chat;
};

/** The direct chat with a person: made now or the one the pair already has. */
export function useOpenDirectChat(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/direct-chats", {
          params: { path: { projectId } },
          body: { user_id: userId },
        }),
      ),
    onSuccess: putChat(queryClient, projectId),
  });
}

export function useCreateGroup(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { title: string; member_ids: string[] }) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/group-chats", {
          params: { path: { projectId } },
          body,
        }),
      ),
    onSuccess: putChat(queryClient, projectId),
  });
}

export function useAddMembers(projectId: string, chatId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (userIds: string[]) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/chats/{chatId}/members", {
          params: { path: { projectId, chatId } },
          body: { user_ids: userIds },
        }),
      ),
    onSuccess: putChat(queryClient, projectId),
  });
}

/** Removes a member of a group; the user themselves — leaves it. */
export function useRemoveMember(projectId: string, chatId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) => {
      const { error, response } = await client.DELETE(
        "/api/admin/v1/projects/{projectId}/chats/{chatId}/members/{userId}",
        { params: { path: { projectId, chatId, userId } } },
      );
      if (!response.ok) throw new ApiError(response.status, error?.message ?? "", error);
    },
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: chatKeys.chat(projectId, chatId) }),
        queryClient.invalidateQueries({ queryKey: chatKeys.list(projectId) }),
      ]),
  });
}

/** Fresh download links of an attachment whose links in the history expired (ADR-0106 п. 6). */
export function useAttachmentLinks(
  projectId: string,
  chatId: string,
  attachmentId: string,
  enabled: boolean,
) {
  const { client } = useApi();
  return useQuery({
    enabled,
    queryKey: chatKeys.attachment(projectId, attachmentId),
    queryFn: async () =>
      unwrap(
        await client.GET(
          "/api/admin/v1/projects/{projectId}/chats/{chatId}/attachments/{attachmentId}",
          { params: { path: { projectId, chatId, attachmentId } } },
        ),
      ),
    // A link lives 15 minutes; the attachment reads it again before it expires (`useLinks`).
    staleTime: 10 * 60_000,
    retry: false,
  });
}
