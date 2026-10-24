import { useId, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { NoMatchIcon, UsersIcon } from "@/components/icons";
import { SearchInput } from "@/components/search-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n";
import { ROLE_LABELS } from "@/lib/access";
import type { ChatContact } from "@/lib/chat";
import { errorText } from "@/lib/errors";
import { LoadState } from "@/pages/app-layout";
import { useChatContacts, useCreateGroup, useOpenDirectChat } from "./queries";

/** Contacts whose name has the search text. */
export const matching = (contacts: readonly ChatContact[], search: string) => {
  const q = search.trim().toLowerCase();
  return q ? contacts.filter((c) => c.name.toLowerCase().includes(q)) : contacts;
};

/** People as checkboxes: who goes into a group. */
export function PeoplePicker({
  people,
  chosen,
  onChange,
  legend,
}: {
  people: readonly ChatContact[];
  chosen: ReadonlySet<string>;
  onChange: (chosen: Set<string>) => void;
  legend: string;
}) {
  return (
    <fieldset className="grid max-h-72 gap-1 overflow-y-auto rounded-md border p-2">
      <legend className="px-1 text-sm font-medium">{legend}</legend>
      {people.map((c) => (
        <label
          key={c.id}
          className="flex items-center gap-2 rounded px-1 py-1 text-sm hover:bg-accent"
        >
          <input
            type="checkbox"
            checked={chosen.has(c.id)}
            onChange={(e) => {
              const next = new Set(chosen);
              if (e.target.checked) next.add(c.id);
              else next.delete(c.id);
              onChange(next);
            }}
          />
          <span className="flex-1">{c.name}</span>
          <span className="text-xs text-muted-foreground">{ROLE_LABELS[c.role]}</span>
        </label>
      ))}
    </fieldset>
  );
}

/**
 * «New chat» in the right column: a direct chat with one of the user's contacts, or a group of them
 * with a name (ADR-0100 п. 4: who may talk to whom the API decides, the list shows only them).
 */
export function NewChat({
  projectId,
  onOpened,
  onCancel,
}: {
  projectId: string;
  onOpened: (chatId: string) => void;
  onCancel: () => void;
}) {
  const { chats: c, common } = useT();
  const t = c.newDialog;
  const contacts = useChatContacts(projectId);
  const direct = useOpenDirectChat(projectId);
  const group = useCreateGroup(projectId);
  const [mode, setMode] = useState<"person" | "group">("person");
  const [search, setSearch] = useState("");
  const [title, setTitle] = useState("");
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | undefined>();
  const nameId = useId();
  const people = matching(contacts.data ?? [], search);

  async function openWith(person: ChatContact) {
    setError(undefined);
    try {
      onOpened((await direct.mutateAsync(person.id)).id);
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function createGroup() {
    setError(undefined);
    if (chosen.size === 0) return setError(t.chooseMembers);
    try {
      onOpened((await group.mutateAsync({ title: title.trim(), member_ids: [...chosen] })).id);
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <section aria-label={t.title} className="flex min-h-0 flex-col gap-3 overflow-y-auto p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">{t.title}</h2>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {common.cancel}
        </Button>
      </div>
      <div role="radiogroup" aria-label={t.title} className="flex gap-1">
        {(["person", "group"] as const).map((m) => (
          <Button
            key={m}
            role="radio"
            aria-checked={mode === m}
            size="sm"
            variant={mode === m ? "default" : "outline"}
            onClick={() => setMode(m)}
          >
            {m === "person" ? t.person : t.group}
          </Button>
        ))}
      </div>
      <SearchInput
        aria-label={t.search}
        placeholder={t.search}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="max-w-sm"
      />
      <LoadState isPending={contacts.isPending} error={contacts.error} />
      {contacts.data?.length === 0 && <EmptyState icon={UsersIcon}>{t.nobody}</EmptyState>}
      {contacts.data && contacts.data.length > 0 && people.length === 0 && (
        <EmptyState icon={NoMatchIcon}>{c.noMatch}</EmptyState>
      )}
      {mode === "person" ? (
        <ul className="grid gap-1">
          {people.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                aria-label={t.open(p.name)}
                disabled={direct.isPending}
                onClick={() => void openWith(p)}
                className="flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm hover:bg-accent"
              >
                <span className="flex-1 font-medium">{p.name}</span>
                <span className="text-xs text-muted-foreground">{ROLE_LABELS[p.role]}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <form
          className="grid max-w-md gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void createGroup();
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor={nameId}>{t.groupName}</Label>
            <Input
              id={nameId}
              required
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          {people.length > 0 && (
            <PeoplePicker people={people} chosen={chosen} onChange={setChosen} legend={t.members} />
          )}
          <Button type="submit" disabled={group.isPending || title.trim() === ""}>
            {group.isPending ? t.creating : t.create}
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
