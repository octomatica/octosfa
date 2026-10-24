import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useApi } from "@/lib/api-context";
import { ChatRealtime, type RealtimeEvent, realtimeUrl } from "@/lib/chat-realtime";
import { type ChatSync, chatKeys, chatSync, useAvailableChats } from "./queries";

/** Turns an event of the WebSocket into the REST reads it asks for (ADR-0104 п. 3). */
export function applyEvent(sync: ChatSync, event: RealtimeEvent): Promise<void> | void {
  switch (event.type) {
    case "message.created":
      return sync.created(event.chat_id, event.seq);
    case "message.deleted":
      return sync.deleted(event.chat_id, event.seq);
    case "chat.read":
      return sync.read(event.chat_id);
    case "chat.changed":
      return sync.changed(event.chat_id);
  }
}

/**
 * The messenger WebSocket of the open project (task M.8, ADR-0103, ADR-0104): connected while the
 * user takes part in chats there and the messenger is on, whatever screen of the project is open —
 * the menu counter follows new messages too. Renders nothing.
 */
export function ChatRealtimeConnection({
  projectId,
  enabled,
}: {
  projectId: string;
  /** The user's role takes part in chats (`canUseChats`). */
  enabled: boolean;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const available = useAvailableChats(projectId, enabled) !== undefined;
  useEffect(() => {
    if (!available) return;
    const sync = chatSync(api.client, queryClient, projectId);
    // A failed read is repeated by the next event, reconnect or the list's own refresh.
    const quietly = (run: () => Promise<void> | void) =>
      void Promise.resolve()
        .then(run)
        .catch(() => undefined);
    const connection = new ChatRealtime({
      url: realtimeUrl(api.baseUrl, window.location.origin),
      projectId,
      token: (renew) => api.accessToken(renew),
      onReady: () => quietly(() => sync.ready()),
      onEvent: (event) => quietly(() => applyEvent(sync, event)),
      // Messenger turned off or the membership gone: the list answers 403 and «Chats» goes.
      onRefused: () => void queryClient.invalidateQueries({ queryKey: chatKeys.list(projectId) }),
    });
    connection.start();
    return () => connection.stop();
  }, [api, queryClient, projectId, available]);
  return null;
}
