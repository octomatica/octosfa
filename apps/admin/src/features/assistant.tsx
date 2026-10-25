import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMatches, useParams } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState } from "react";
import { AssistantIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { useLanguage } from "@/i18n/locale";
import { useApi } from "@/lib/api-context";
import { Conversation } from "@/lib/assistant";
import type { SessionUser } from "@/lib/session";

// react-markdown and the texts of the help load with the first open of the panel.
const AssistantPanel = lazy(() =>
  import("./assistant-panel").then((m) => ({ default: m.AssistantPanel })),
);

/** Whether the assistant is on, and the suggestions of the screen (ADR-0122 п. 8). */
function useAssistantStatus(projectId: string | undefined, route: string) {
  const { client } = useApi();
  const { locale } = useLanguage();
  return useQuery({
    // The suggestions are in the language of the interface.
    queryKey: ["assistant", projectId ?? null, route, locale] as const,
    queryFn: async () => {
      const { data } = await client.GET("/api/admin/v1/assistant", {
        params: { query: { ...(projectId ? { project_id: projectId } : {}), route } },
      });
      // Refused or out of reach — no button, the rest of the admin works as before (A-6).
      return data ?? { enabled: false, suggestions: [] };
    },
    // Another screen keeps the button while its suggestions load.
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
  });
}

/**
 * «Ask assistant» of the top bar (issue 144, В1): a panel on the right over the screen. Going to
 * another screen keeps it open and the conversation goes on; it lives until «New conversation» or a
 * reload (В2). No key of the provider on the server — no button (A-6).
 */
export function AssistantButton({ user }: { user: SessionUser }) {
  const api = useApi();
  const t = useT();
  const route = useMatches({ select: (matches) => matches.at(-1)?.fullPath ?? "" });
  const projectId = useParams({ strict: false, select: (p) => p.projectId });
  const status = useAssistantStatus(projectId, route);
  const [conversation] = useState(() => new Conversation(api.client));
  const [open, setOpen] = useState(false);
  const close = () => {
    // A closed panel needs no answer: the API stops the request to the model (ADR-0122).
    conversation.stop();
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        conversation.stop();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, conversation]);
  useEffect(() => () => conversation.stop(), [conversation]);

  if (!status.data?.enabled) return null;
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <AssistantIcon className="size-4" />
        {t.assistant.button}
      </Button>
      {open && (
        <Suspense fallback={null}>
          <AssistantPanel
            user={user}
            conversation={conversation}
            where={{ projectId, route }}
            suggestions={status.data.suggestions}
            onClose={close}
          />
        </Suspense>
      )}
    </>
  );
}
