// The user menu of the header (task 7.10, RFC-4): who is signed in, the theme System / Light / Dark,
// the language System / English / Русский (ADR-0094 п. 2), «What OctoSFA can do» (issue 398),
// «Sign out».

import { Link } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDownIcon, ShowcaseIcon, SignOutIcon, UserIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { LANGUAGE_PREFERENCES, setLanguagePreference, useLanguage } from "@/i18n/locale";
import { cn } from "@/lib/utils";
import { setThemePreference, THEME_PREFERENCES, useTheme } from "@/theme/preference";

export function UserMenu({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const box = useRef<HTMLDivElement>(null);
  const t = useT().userMenu;
  const theme = useTheme().preference;
  const language = useLanguage().preference;
  useEffect(() => {
    if (!open) return;
    const away = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", away);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", away);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={t.button(email)}
        onClick={() => setOpen((v) => !v)}
      >
        <UserIcon className="size-4 text-muted-foreground" />
        <span className="text-muted-foreground">{email}</span>
        <ChevronDownIcon className="size-3 text-muted-foreground" />
      </Button>
      {open && (
        <section
          id={panelId}
          aria-label={t.title}
          className="absolute right-0 z-40 mt-2 grid w-64 gap-3 rounded-md border bg-card p-3 text-card-foreground shadow-lg"
        >
          <p className="truncate text-sm font-medium">{email}</p>
          <Choice
            legend={t.theme}
            options={THEME_PREFERENCES}
            labels={t.themes}
            value={theme}
            onChange={setThemePreference}
          />
          <Choice
            legend={t.language}
            options={LANGUAGE_PREFERENCES}
            labels={t.languages}
            value={language}
            onChange={setLanguagePreference}
          />
          <Button asChild variant="ghost" size="sm" className="justify-start">
            <Link to="/features" onClick={() => setOpen(false)}>
              <ShowcaseIcon className="size-4" />
              {t.showcase}
            </Link>
          </Button>
          <Button variant="outline" size="sm" onClick={onSignOut}>
            <SignOutIcon className="size-4" />
            {t.signOut}
          </Button>
        </section>
      )}
    </div>
  );
}

/** A row of radio buttons that looks like a segmented control. */
function Choice<T extends string>({
  legend,
  options,
  labels,
  value,
  onChange,
}: {
  legend: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="grid gap-1">
      <legend className="mb-1 text-xs text-muted-foreground">{legend}</legend>
      <div className="grid grid-cols-3 gap-1 rounded-md bg-muted p-1">
        {options.map((option) => (
          <label
            key={option}
            className={cn(
              "cursor-pointer rounded px-2 py-1 text-center text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
              value === option
                ? "bg-background font-medium text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <input
              type="radio"
              name={name}
              value={option}
              checked={value === option}
              onChange={() => onChange(option)}
              className="sr-only"
            />
            {labels[option]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
