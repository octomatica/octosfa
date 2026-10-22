// The user menu of the header (task 7.10, RFC-4): who is signed in, the theme System / Light / Dark,
// «Sign out».
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  setThemePreference,
  THEME_PREFERENCES,
  type ThemePreference,
  useTheme,
} from "@/theme/preference";

const THEME_LABELS: Record<ThemePreference, string> = {
  system: "System",
  light: "Light",
  dark: "Dark",
};

export function UserMenu({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const themeName = useId();
  const box = useRef<HTMLDivElement>(null);
  const { preference } = useTheme();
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
        aria-label={`User menu, ${email}`}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="text-muted-foreground">{email}</span>
        <ChevronIcon />
      </Button>
      {open && (
        <section
          id={panelId}
          aria-label="User menu"
          className="absolute right-0 z-40 mt-2 grid w-64 gap-3 rounded-md border bg-card p-3 text-card-foreground shadow-lg"
        >
          <p className="truncate text-sm font-medium">{email}</p>
          <fieldset className="grid gap-1">
            <legend className="mb-1 text-xs text-muted-foreground">Theme</legend>
            <div className="grid grid-cols-3 gap-1 rounded-md bg-muted p-1">
              {THEME_PREFERENCES.map((p) => (
                <label
                  key={p}
                  className={cn(
                    "cursor-pointer rounded px-2 py-1 text-center text-sm has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
                    preference === p
                      ? "bg-background font-medium text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <input
                    type="radio"
                    name={themeName}
                    value={p}
                    checked={preference === p}
                    onChange={() => setThemePreference(p)}
                    className="sr-only"
                  />
                  {THEME_LABELS[p]}
                </label>
              ))}
            </div>
          </fieldset>
          <Button variant="outline" size="sm" onClick={onSignOut}>
            Sign out
          </Button>
        </section>
      )}
    </div>
  );
}

function ChevronIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <path d="M4 6l4 4 4-4" />
    </svg>
  );
}
