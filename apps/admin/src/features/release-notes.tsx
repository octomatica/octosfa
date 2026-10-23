import { useState } from "react";
import Markdown from "react-markdown";
import { t } from "@/i18n";
import { firstLine, hasMoreNotes } from "@/lib/app-versions";

/**
 * Release notes of a version (ADR-0069 п. 14): folded to their first line, «More» shows the whole
 * Markdown. Raw HTML is not rendered and react-markdown drops `javascript:` links; links open in a
 * new tab.
 */
export function ReleaseNotes({ notes, version }: { notes: string; version: string }) {
  const [open, setOpen] = useState(false);
  if (notes.trim() === "") return <span className="text-muted-foreground">—</span>;
  const more = hasMoreNotes(notes);
  return (
    <div className="grid gap-1">
      {open ? (
        <div className="grid gap-2 text-sm [&_h2]:font-semibold [&_h3]:font-semibold [&_a]:text-link [&_a]:underline [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5">
          <Markdown
            skipHtml
            components={{
              a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
            }}
          >
            {notes}
          </Markdown>
        </div>
      ) : (
        <span>{firstLine(notes)}</span>
      )}
      {more && (
        <button
          type="button"
          className="justify-self-start text-xs text-link underline"
          aria-expanded={open}
          aria-label={t().appVersions.moreOf(open, version)}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? t().appVersions.less : t().appVersions.more}
        </button>
      )}
    </div>
  );
}
