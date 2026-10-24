import { Link, useParams } from "@tanstack/react-router";
import { ChatsIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { canUseChats } from "@/lib/access";
import { useApi } from "@/lib/api-context";
import { type ChatEntity, cardParam } from "@/lib/chat";
import { useAvailableChats } from "./queries";

/**
 * «Send to chat» on a task, visit or outlet (ADR-0108 п. 5): opens «Chats» with the card waiting for
 * the next message of the chat the user picks. Shown only while the messenger is open to the user.
 */
export function SendToChat({ entity }: { entity: ChatEntity }) {
  const t = useT().chats;
  const projectId = useParams({ strict: false, select: (p) => p.projectId }) ?? "";
  const user = useApi().session.get()?.user;
  const allowed = user !== undefined && projectId !== "" && canUseChats(user, projectId);
  const chats = useAvailableChats(projectId, allowed);
  if (!allowed || !chats) return null;
  return (
    <Button asChild size="sm" variant="outline" className="justify-self-start">
      <Link
        to="/projects/$projectId/chats"
        params={{ projectId }}
        search={{ card: cardParam(entity) }}
      >
        <ChatsIcon className="size-4" />
        {t.sendToChat}
      </Link>
    </Button>
  );
}
