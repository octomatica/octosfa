import { type ComponentType, type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";

/**
 * A button whose action asks first, in place: «Reset password» → what it does → «Yes, reset
 * password» / «Cancel». `onConfirm` shows its own
 * errors. For actions the admin cannot take back (a reset password, a revoked phone).
 */
export function ConfirmAction({
  label,
  icon: Icon,
  confirmLabel,
  children,
  disabled,
  variant = "outline",
  onConfirm,
}: {
  label: string;
  /** Shown before the label of the first button. */
  icon?: ComponentType<{ className?: string }>;
  confirmLabel?: string;
  /** What happens: shown before the action runs. */
  children: ReactNode;
  disabled?: boolean;
  variant?: "default" | "outline";
  onConfirm: () => Promise<void> | void;
}) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  if (!asking) {
    return (
      <Button size="sm" variant={variant} disabled={disabled} onClick={() => setAsking(true)}>
        {Icon && <Icon className="size-4" />}
        {label}
      </Button>
    );
  }
  return (
    <fieldset aria-label={label} className="grid gap-2 rounded-md border p-3 text-sm">
      <div>{children}</div>
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={pending}
          onClick={async () => {
            setPending(true);
            try {
              await onConfirm();
            } finally {
              setPending(false);
              setAsking(false);
            }
          }}
        >
          {confirmLabel ?? t.common.confirm(label)}
        </Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => setAsking(false)}>
          {t.common.cancel}
        </Button>
      </div>
    </fieldset>
  );
}
