// One-time passwords (task 4.4, ADR-0049 В1, ADR-0051 п. 3): the server sends a generated password
// once and keeps only its hash, so the admin must not lose it by a stray click or a closed tab.
import { type ReactNode, useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * While `active`, closing or reloading the tab asks the browser's «Leave site?»: the page holds
 * passwords nobody can show again.
 */
export function useLeaveWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers show the prompt only when a value is returned.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);
}

/**
 * A modal with the password of one user and «Copy». It closes only by «Done»: no click outside, no
 * Escape — the password is shown this once.
 */
export function PasswordDialog({
  title,
  password,
  children,
  onDone,
}: {
  title: string;
  password: string;
  /** Who gets the password and what happens next. */
  children: ReactNode;
  onDone: () => void;
}) {
  const titleId = useId();
  const [copied, setCopied] = useState<"yes" | "failed" | undefined>();
  useLeaveWarning(true);

  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="grid w-full max-w-md gap-4 rounded-lg border bg-background p-6 shadow-lg"
      >
        <h2 id={titleId} className="text-lg font-semibold">
          {title}
        </h2>
        <div className="text-sm">{children}</div>
        <div className="flex items-center gap-2">
          <Input
            readOnly
            aria-label="Password"
            value={password}
            onFocus={(e) => e.target.select()}
            className="h-11 flex-1 bg-muted font-mono text-lg tracking-wider"
          />
          <Button variant="outline" onClick={() => void copy()}>
            Copy
          </Button>
        </div>
        {copied && (
          <p role="status" className="text-sm text-muted-foreground">
            {copied === "yes"
              ? "Copied to the clipboard."
              : "Could not copy: select the password and copy it by hand."}
          </p>
        )}
        <p className="text-sm font-medium">
          The password is shown only now. If it is lost, reset the password.
        </p>
        <div className="flex justify-end">
          <Button autoFocus onClick={onDone}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}
