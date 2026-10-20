// Inputs of the builder editor (task 2.9): every change goes straight into the draft document,
// which saves itself; errors under a field only hint — the publication checks decide.
import { type ReactNode, useEffect, useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { keyError } from "@/lib/builder/keys";

function Hint({ id, error, hint }: { id: string; error?: string | undefined; hint?: string }) {
  if (error) {
    return (
      <p id={id} className="text-sm text-destructive">
        {error}
      </p>
    );
  }
  return hint ? (
    <p id={id} className="text-xs text-muted-foreground">
      {hint}
    </p>
  ) : null;
}

interface TextProps {
  label: string;
  value: unknown;
  /** `undefined` — the field is left empty (and removed from the document). */
  onChange: (value: string | undefined) => void;
  hint?: string;
  error?: string | undefined;
  /** Keep an empty string instead of removing the field (titles and labels are required). */
  keepEmpty?: boolean;
  multiline?: boolean;
}

/** A string field of the document. */
export function TextField({
  label,
  value,
  onChange,
  hint,
  error,
  keepEmpty,
  multiline,
}: TextProps) {
  const id = useId();
  const text = typeof value === "string" ? value : "";
  const describe = error || hint ? `${id}-hint` : undefined;
  const change = (v: string) => onChange(v === "" && !keepEmpty ? undefined : v);
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {multiline ? (
        <textarea
          id={id}
          className="min-h-16 rounded-md border border-input bg-transparent px-3 py-2 text-sm"
          value={text}
          aria-describedby={describe}
          onChange={(e) => change(e.target.value)}
        />
      ) : (
        <Input
          id={id}
          value={text}
          aria-invalid={error ? true : undefined}
          aria-describedby={describe}
          onChange={(e) => change(e.target.value)}
        />
      )}
      <Hint id={`${id}-hint`} error={error} {...(hint ? { hint } : {})} />
    </div>
  );
}

const numberText = (v: unknown) => (typeof v === "number" ? String(v) : "");

interface NumberProps {
  label: string;
  value: unknown;
  onChange: (value: number | undefined) => void;
  /** Whole numbers only, at least `min`. */
  integer?: boolean;
  min?: number | undefined;
  hint?: string;
}

/**
 * A number field: what is typed stays while it is not a number yet (`-`, `1.`); the document gets
 * the number, or loses the field when it is emptied.
 */
export function NumberField({ label, value, onChange, integer, min, hint }: NumberProps) {
  const id = useId();
  const [text, setText] = useState(numberText(value));
  // The document changed elsewhere (another node selected, a reload): show its value.
  useEffect(() => {
    setText((current) =>
      Number(current) === value && current !== "" ? current : numberText(value),
    );
  }, [value]);
  const parsed = text.trim() === "" ? undefined : Number(text);
  let error: string | undefined;
  if (parsed !== undefined && !Number.isFinite(parsed)) error = "Enter a number";
  else if (parsed !== undefined && integer && !Number.isInteger(parsed)) error = "A whole number";
  else if (parsed !== undefined && min !== undefined && parsed < min) error = `At least ${min}`;
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        inputMode="decimal"
        value={text}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${id}-hint` : undefined}
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          const n = next.trim() === "" ? undefined : Number(next);
          if (n === undefined || Number.isFinite(n)) onChange(n);
        }}
      />
      <Hint id={`${id}-hint`} error={error} {...(hint ? { hint } : {})} />
    </div>
  );
}

/** A yes/no field of the document. */
export function CheckField({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="grid gap-0.5">
      <label htmlFor={id} className="flex items-center gap-2 text-sm font-medium">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(e) => onChange(e.target.checked)}
        />
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="pl-6 text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

/** A choice of the document from a short list. */
export function SelectField({
  label,
  value,
  options,
  onChange,
  hint,
  error,
  disabled,
}: {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  hint?: string;
  error?: string | undefined;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        className="h-9 rounded-md border bg-transparent px-2 text-sm"
        value={value}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${id}-hint` : undefined}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <Hint id={`${id}-hint`} error={error} {...(hint ? { hint } : {})} />
    </div>
  );
}

/**
 * The key of a template, block, question or option (RFC-2 «Правила ключей»): editable until a
 * published version has it, then read-only.
 */
export function KeyField({
  label = "Key",
  value,
  editable,
  taken,
  onChange,
}: {
  label?: string;
  value: unknown;
  editable: boolean;
  taken: ReadonlySet<string>;
  onChange: (key: string) => void;
}) {
  const key = typeof value === "string" ? value : "";
  return editable ? (
    <TextField
      label={label}
      value={key}
      keepEmpty
      onChange={(v) => onChange(v ?? "")}
      error={keyError(key, taken)}
      hint="Used in reports and conditions. It cannot change after publication."
    />
  ) : (
    <ReadOnlyKey label={label} value={key} />
  );
}

function ReadOnlyKey({ label, value }: { label: string; value: string }) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} value={value} readOnly aria-describedby={`${id}-hint`} className="bg-muted" />
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        Published: the key cannot change.
      </p>
    </div>
  );
}

/** A titled group of fields. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-3" aria-label={title}>
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/**
 * Where a condition is edited (the condition editor comes with task 2.10). A condition of the
 * document is shown and kept as it is.
 */
export function ConditionSlot({
  title,
  condition,
  empty,
}: {
  title: string;
  condition: unknown;
  empty: string;
}) {
  return (
    <Section title={title}>
      {condition === undefined ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <pre className="overflow-x-auto rounded-md bg-muted p-2 text-xs">
          {JSON.stringify(condition, null, 2)}
        </pre>
      )}
      <p className="text-xs text-muted-foreground">
        Conditions are edited in the JSON file for now (Export JSON, Import JSON); the condition
        editor comes later.
      </p>
    </Section>
  );
}
