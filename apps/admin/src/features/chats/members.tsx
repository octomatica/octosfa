import { useState } from "react";
import { AddIcon, RemoveIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/features/confirm-action";
import { useT } from "@/i18n";
import { ROLE_LABELS } from "@/lib/access";
import type { ChatDetails } from "@/lib/chat";
import { personName } from "@/lib/chat";
import { errorText } from "@/lib/errors";
import { PeoplePicker } from "./new-chat";
import { useAddMembers, useChatContacts, useRemoveMember } from "./queries";

/**
 * Members of a group or a team chat. In a group its author and the Project admin add and remove
 * members, anyone may leave; a team chat follows the team structure, nobody changes it here
 * (ADR-0102 п. 2, 4).
 */
export function MembersPanel({
  projectId,
  chat,
  me,
  onClose,
  onLeft,
}: {
  projectId: string;
  chat: ChatDetails;
  me: string;
  onClose: () => void;
  onLeft: () => void;
}) {
  const { chats: c, common } = useT();
  const t = c.membersPanel;
  const manage = chat.kind === "group" && chat.can_manage;
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | undefined>();
  const contacts = useChatContacts(projectId, manage && adding);
  const add = useAddMembers(projectId, chat.id);
  const remove = useRemoveMember(projectId, chat.id);
  const inChat = new Set(chat.members.map((m) => m.id));
  const candidates = (contacts.data ?? []).filter((p) => !inChat.has(p.id));

  const run = async (action: () => Promise<unknown>) => {
    setError(undefined);
    try {
      await action();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  };

  return (
    <aside
      aria-label={t.title}
      className="flex min-h-0 flex-col gap-3 overflow-y-auto border-l p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{t.title}</h2>
        <Button variant="ghost" size="sm" onClick={onClose}>
          {common.close}
        </Button>
      </div>
      {chat.kind === "team" && <p className="text-sm text-muted-foreground">{c.teamNote}</p>}
      <ul className="grid gap-1 text-sm">
        {chat.members.map((m) => (
          <li key={m.id} className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate">
              {personName(m)}
              {m.id === me && <span className="text-muted-foreground"> ({t.you})</span>}
              {!m.active && <span className="text-muted-foreground"> · {t.inactive}</span>}
            </span>
            {m.role && <span className="text-xs text-muted-foreground">{ROLE_LABELS[m.role]}</span>}
            {manage && m.id !== me && (
              <Button
                variant="ghost"
                size="sm"
                className="px-2"
                aria-label={t.remove(personName(m))}
                title={t.remove(personName(m))}
                disabled={remove.isPending}
                onClick={() => void run(() => remove.mutateAsync(m.id))}
              >
                <RemoveIcon className="size-4" />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {manage &&
        (adding ? (
          <div className="grid gap-2">
            {contacts.data && candidates.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t.nobodyToAdd}</p>
            ) : (
              <PeoplePicker
                people={candidates}
                chosen={chosen}
                onChange={setChosen}
                legend={t.add}
              />
            )}
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={chosen.size === 0 || add.isPending}
                onClick={async () => {
                  if (await run(() => add.mutateAsync([...chosen]))) {
                    setChosen(new Set());
                    setAdding(false);
                  }
                }}
              >
                {t.addSelected}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
                {common.cancel}
              </Button>
            </div>
          </div>
        ) : (
          <Button
            size="sm"
            variant="outline"
            className="justify-self-start"
            onClick={() => setAdding(true)}
          >
            <AddIcon className="size-4" />
            {t.add}
          </Button>
        ))}
      {chat.kind === "group" && (
        <ConfirmAction
          label={t.leave}
          onConfirm={async () => {
            if (await run(() => remove.mutateAsync(me))) onLeft();
          }}
        >
          {t.leaveConfirm}
        </ConfirmAction>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </aside>
  );
}
