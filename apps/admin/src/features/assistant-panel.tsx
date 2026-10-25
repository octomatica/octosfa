import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Markdown, { type Components } from "react-markdown";
import {
  AssistantIcon,
  HelpfulIcon,
  HelpIcon,
  NewConversationIcon,
  NotHelpfulIcon,
  SendIcon,
  StopIcon,
} from "@/components/icons";
import { SearchInput } from "@/components/search-input";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { useLanguage } from "@/i18n/locale";
import {
  type AnswerProblem,
  type Conversation,
  type Exchange,
  helpLinkId,
  MAX_QUESTION_CHARS,
  type Where,
} from "@/lib/assistant";
import { helpRoles, searchArticles, visibleArticles } from "@/lib/help";
import { helpArticles } from "@/lib/help-texts";
import type { SessionUser } from "@/lib/session";

/**
 * Links of an answer: only `help:<id>` — an article on the help page. The server keeps no other link
 * (ADR-0122 п. 5); anything else here is shown as text. No remark-gfm: it would turn a bare address
 * into a link past that filter.
 */
const answerComponents: Components = {
  a: ({ href, children }) => {
    const id = helpLinkId(href);
    return id ? (
      <Link to="/help" search={{ article: id }} className="text-link underline">
        {children}
      </Link>
    ) : (
      <span>{children}</span>
    );
  },
  img: () => null,
};
const keepHelpLinks = (url: string) => (helpLinkId(url) ? url : "");

/** The panel of «Ask assistant» (В1): suggestions, the conversation, the question field. */
export function AssistantPanel({
  user,
  conversation,
  where,
  suggestions,
  onClose,
}: {
  user: SessionUser;
  conversation: Conversation;
  where: Where;
  suggestions: readonly string[];
  onClose: () => void;
}) {
  const t = useT();
  const m = t.assistant;
  const exchanges = useSyncExternalStore(conversation.subscribe, conversation.get);
  const busy = exchanges.some((e) => e.status === "streaming");
  const [question, setQuestion] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  // The newest text in view as it comes.
  useEffect(() => {
    const el = scroller.current;
    if (el && exchanges.length > 0) el.scrollTop = el.scrollHeight;
  }, [exchanges]);

  const ask = (text: string) => {
    if (!text.trim() || busy) return;
    setQuestion("");
    void conversation.ask(text, where);
    field.current?.focus();
  };
  const last = exchanges.at(-1);

  return (
    <aside
      aria-label={m.title}
      className="fixed inset-y-0 right-0 z-50 grid w-full max-w-md grid-rows-[auto_1fr_auto] border-l bg-background shadow-lg"
    >
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <AssistantIcon className="size-4 text-link" />
        <h2 className="font-semibold">{m.title}</h2>
        <div className="ml-auto flex gap-1">
          {exchanges.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => conversation.reset()}>
              <NewConversationIcon className="size-4" />
              {m.newConversation}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={onClose}>
            {t.common.close}
          </Button>
        </div>
      </div>

      <div ref={scroller} className="overflow-y-auto p-4">
        {exchanges.length === 0 ? (
          <div className="grid gap-4 text-sm">
            <p className="text-muted-foreground">{m.intro}</p>
            {suggestions.length > 0 && (
              <section aria-label={m.suggestions} className="grid gap-2">
                <h3 className="font-medium">{m.suggestions}</h3>
                <ul className="grid gap-2">
                  {suggestions.map((s) => (
                    <li key={s}>
                      <button
                        type="button"
                        className="w-full rounded-lg border px-3 py-2 text-left hover:bg-accent"
                        onClick={() => ask(s)}
                      >
                        {s}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        ) : (
          <ol aria-label={m.conversation} className="grid gap-5">
            {exchanges.map((e) => (
              <ExchangeView
                key={e.id}
                exchange={e}
                conversation={conversation}
                search={e === last && e.problem !== undefined && e.problem !== "stopped"}
                user={user}
                projectId={where.projectId}
              />
            ))}
          </ol>
        )}
      </div>

      <form
        className="grid gap-2 border-t p-4"
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
      >
        <div className="flex items-end gap-2">
          <textarea
            ref={field}
            // biome-ignore lint/a11y/noAutofocus: the panel opens to ask a question
            autoFocus
            aria-label={m.question}
            placeholder={m.placeholder}
            rows={2}
            maxLength={MAX_QUESTION_CHARS}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                ask(question);
              }
            }}
            className="min-h-10 flex-1 resize-none rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {busy ? (
            <Button type="button" variant="outline" onClick={() => conversation.stop()}>
              <StopIcon className="size-4" />
              {m.stop}
            </Button>
          ) : (
            <Button type="submit" disabled={!question.trim()}>
              <SendIcon className="size-4" />
              {m.send}
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{m.privacy}</p>
      </form>
    </aside>
  );
}

function ExchangeView({
  exchange: e,
  conversation,
  search,
  user,
  projectId,
}: {
  exchange: Exchange;
  conversation: Conversation;
  search: boolean;
  user: SessionUser;
  projectId: string | undefined;
}) {
  const m = useT().assistant;
  const navigate = useNavigate();
  return (
    <li className="grid gap-2 text-sm">
      <div className="justify-self-end rounded-2xl bg-muted px-3 py-2 whitespace-pre-wrap">
        <span className="sr-only">{m.you}: </span>
        {e.question}
      </div>
      {e.answer && (
        <div className="grid gap-2 leading-relaxed [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_li]:mt-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5">
          <Markdown components={answerComponents} urlTransform={keepHelpLinks}>
            {e.answer}
          </Markdown>
        </div>
      )}
      {e.status === "streaming" && (
        <p aria-live="polite" className="text-muted-foreground">
          {m.writing}
        </p>
      )}
      {e.problem && <Problem problem={e.problem} />}
      {search && <HelpSearch user={user} projectId={projectId} />}
      {e.truncated && <p className="text-muted-foreground">{m.truncated}</p>}
      {e.articles.length > 0 && (
        <nav aria-label={m.articles} className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <HelpIcon className="size-4 text-muted-foreground" />
          {e.articles.map((a) => (
            <Link key={a.id} to="/help" search={{ article: a.id }} className="text-link underline">
              {a.title}
            </Link>
          ))}
        </nav>
      )}
      {e.screens.length > 0 && (
        <nav aria-label={m.screens} className="flex flex-wrap gap-2">
          {e.screens.map((s) => (
            <Button
              key={s.path}
              variant="outline"
              size="sm"
              // A path the server built from the routes of the article (ADR-0122 п. 5).
              onClick={() => void navigate({ to: s.path as "/" })}
            >
              {m.openScreen(s.title)}
            </Button>
          ))}
        </nav>
      )}
      {e.status === "done" && <Rating exchange={e} conversation={conversation} />}
    </li>
  );
}

function Problem({ problem }: { problem: AnswerProblem }) {
  const m = useT().assistant;
  const text = {
    limit_user: m.limitUser,
    limit_client: m.limitClient,
    unavailable: m.unavailable,
    stopped: m.stopped,
  }[problem];
  return problem === "stopped" ? (
    <p className="text-muted-foreground">{text}</p>
  ) : (
    <p role="alert" className="text-destructive">
      {text}
    </p>
  );
}

function Rating({ exchange, conversation }: { exchange: Exchange; conversation: Conversation }) {
  const m = useT().assistant;
  if (exchange.rating) return <p className="text-xs text-muted-foreground">{m.rated}</p>;
  return (
    <div className="flex gap-1">
      <Button
        variant="ghost"
        size="sm"
        className="px-2"
        aria-label={m.helpful}
        title={m.helpful}
        onClick={() => void conversation.rate(exchange.id, "up")}
      >
        <HelpfulIcon className="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="px-2"
        aria-label={m.notHelpful}
        title={m.notHelpful}
        onClick={() => void conversation.rate(exchange.id, "down")}
      >
        <NotHelpfulIcon className="size-4" />
      </Button>
    </div>
  );
}

/** The search of the help when no answer came (В3, A-6): the articles of the user's roles. */
function HelpSearch({ user, projectId }: { user: SessionUser; projectId: string | undefined }) {
  const t = useT();
  const { locale } = useLanguage();
  const [query, setQuery] = useState("");
  const hits = searchArticles(
    visibleArticles(helpArticles(locale), helpRoles(user, projectId)),
    query,
  ).slice(0, 5);
  return (
    <div className="grid gap-2">
      <SearchInput
        aria-label={t.help.search}
        placeholder={t.help.search}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {query.trim() && (
        <ul aria-label={t.help.results} className="grid gap-1">
          {hits.length === 0 ? (
            <li className="text-muted-foreground">{t.help.nothingFound}</li>
          ) : (
            hits.map(({ article }) => (
              <li key={article.id}>
                <Link to="/help" search={{ article: article.id }} className="text-link underline">
                  {article.title}
                </Link>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
