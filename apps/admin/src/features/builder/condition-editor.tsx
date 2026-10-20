// The condition editor of the visit builder (task 2.10, RFC-4 «Редактор условий»): groups «All of»
// / «Any of» with rows «source · operator · value», «+ group» up to three levels, what the editor
// cannot express as read-only items with their text, and the condition in words underneath. The
// model is `lib/condition-editor.ts`; every change goes straight into the draft.
import type { Condition, Literal, Op, Template } from "@sfa/config";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  addItem,
  availableSources,
  type ConditionGroup,
  type ConditionPlace,
  type ConditionRow,
  canAddGroup,
  type EditorItem,
  type EditorRoot,
  findSource,
  fromCondition,
  type GroupMode,
  newRow,
  operatorsFor,
  type ReadOnlyItem,
  type RowIssue,
  removeItem,
  replaceItem,
  rowIssue,
  type SourceOption,
  setMode,
  setOperator,
  setSource,
  toCondition,
  type ValueField,
  valueField,
} from "@/lib/condition-editor";
import {
  conditionNames,
  conditionText,
  describePlace,
  OP_TEXT,
  type PlaceKind,
  type TextPart,
} from "@/lib/condition-text";
import { useBuilder } from "./context";
import { Section } from "./fields";

const sourceId = (s: { kind: string; key: string }) => `${s.kind}:${s.key}`;

const GROUP_NAMES: Record<SourceOption["source"]["kind"], string> = {
  q: "Earlier questions",
  attr: "Outlet attributes",
  product_attr: "SKU attributes",
};

const ISSUE_TEXT: Record<RowIssue, string> = {
  source_unavailable:
    "Not available here: a condition reads only questions above it and the attributes of its place.",
  operator_not_allowed: "This operator does not apply to this source.",
  value_missing: "Enter a value.",
  value_invalid: "Not a value of this source.",
};

const READONLY_TEXT: Record<ReadOnlyItem["reason"], string> = {
  not: "A negation (not) is not edited here.",
  too_deep: "Nested deeper than three levels.",
  unknown: "Not a form the editor knows.",
};

/** What the editor of one condition works with. */
interface Scope {
  sources: readonly SourceOption[];
  names: ReturnType<typeof conditionNames>;
  values: (source: SourceOption["source"]) => readonly string[];
  change: (next: EditorRoot) => void;
  root: EditorRoot;
}

const isListValue = (v: Literal | undefined): v is (string | number | boolean)[] =>
  Array.isArray(v);

/** A list of values typed comma-separated; what is typed stays until it changes elsewhere. */
function ListInput({
  value,
  onChange,
  type,
}: {
  value: Literal | undefined;
  onChange: (value: Literal | undefined) => void;
  type: "text" | "number" | "date";
}) {
  const shown = isListValue(value) ? value.map(String).join(", ") : "";
  const [text, setText] = useState(shown);
  useEffect(() => {
    setText((current) => (split(current).join(", ") === shown ? current : shown));
  }, [shown]);
  return (
    <Input
      aria-label="Values"
      value={text}
      placeholder={type === "date" ? "2026-10-01, 2026-10-15" : "One, another"}
      onChange={(e) => {
        setText(e.target.value);
        const items = split(e.target.value);
        onChange(items.length === 0 ? undefined : items);
      }}
    />
  );
}

const split = (text: string) =>
  text
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");

function Choices({
  options,
  value,
  onChange,
}: {
  options: readonly { key: string; label: string; value: string | boolean }[];
  value: Literal | undefined;
  onChange: (value: Literal | undefined) => void;
}) {
  const chosen = isListValue(value) ? value : [];
  return (
    <fieldset className="flex flex-wrap gap-x-3 gap-y-1" aria-label="Values">
      {options.map((o) => (
        <label key={o.key} className="flex items-center gap-1 text-sm">
          <input
            type="checkbox"
            checked={chosen.includes(o.value)}
            onChange={(e) => {
              const next = e.target.checked
                ? [...chosen, o.value]
                : chosen.filter((v) => v !== o.value);
              onChange(next.length === 0 ? undefined : next);
            }}
          />
          {o.label}
        </label>
      ))}
    </fieldset>
  );
}

const BOOLEAN_OPTIONS = [
  { key: "true", label: "Yes", value: true },
  { key: "false", label: "No", value: false },
];

/** The value field of a row by the type of its source and its operator. */
function ValueInput({
  field,
  value,
  onChange,
  suggestions,
}: {
  field: Exclude<ValueField, { kind: "none" }>;
  value: Literal | undefined;
  onChange: (value: Literal | undefined) => void;
  suggestions: readonly string[];
}) {
  const listId = useId();
  if (field.kind === "boolean" || field.kind === "option") {
    const options =
      field.kind === "boolean"
        ? BOOLEAN_OPTIONS
        : field.options.map((o) => ({ key: o.key, label: o.label, value: o.key }));
    if (field.list) return <Choices options={options} value={value} onChange={onChange} />;
    const current = options.find((o) => o.value === value)?.key ?? "";
    return (
      <select
        aria-label="Value"
        className="h-9 rounded-md border bg-transparent px-2 text-sm"
        value={current}
        onChange={(e) => onChange(options.find((o) => o.key === e.target.value)?.value)}
      >
        <option value="">Choose…</option>
        {options.map((o) => (
          <option key={o.key} value={o.key}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }
  const type = field.kind === "text" ? "text" : field.kind;
  if (field.list) return <ListInput value={value} onChange={onChange} type={type} />;
  const text = typeof value === "string" || typeof value === "number" ? String(value) : "";
  return (
    <>
      <Input
        aria-label="Value"
        type={type === "date" ? "date" : "text"}
        inputMode={type === "number" ? "decimal" : undefined}
        list={suggestions.length > 0 ? listId : undefined}
        value={text}
        onChange={(e) => onChange(e.target.value === "" ? undefined : e.target.value)}
      />
      {suggestions.length > 0 && (
        <datalist id={listId}>
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
    </>
  );
}

function withValue(row: ConditionRow, value: Literal | undefined): ConditionRow {
  const { value: _, ...rest } = row;
  return value === undefined ? rest : { ...rest, value };
}

function RowView({ row, path, scope }: { row: ConditionRow; path: number[]; scope: Scope }) {
  const { sources, root, change } = scope;
  const source = findSource(sources, row.source);
  const issue = rowIssue(row, sources);
  const kinds = ["q", "attr", "product_attr"] as const;
  const ops: Op[] = source ? operatorsFor(source.type) : [row.op];
  const field = source ? valueField(source, row.op) : undefined;
  const replace = (next: ConditionRow) => change(replaceItem(root, path, next));
  return (
    <li className="grid gap-1" aria-label="Condition">
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Source"
          className="h-9 max-w-56 rounded-md border bg-transparent px-2 text-sm"
          value={sourceId(row.source)}
          onChange={(e) => {
            const next = sources.find((s) => sourceId(s.source) === e.target.value);
            if (next) replace(setSource(row, next));
          }}
        >
          {!source && (
            <option value={sourceId(row.source)}>{row.source.key} (not available here)</option>
          )}
          {kinds.map((kind) => {
            const of = sources.filter((s) => s.source.kind === kind);
            return of.length === 0 ? null : (
              <optgroup key={kind} label={GROUP_NAMES[kind]}>
                {of.map((s) => (
                  <option key={sourceId(s.source)} value={sourceId(s.source)}>
                    {s.label}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
        <select
          aria-label="Operator"
          className="h-9 rounded-md border bg-transparent px-2 text-sm"
          value={row.op}
          onChange={(e) => {
            const op = e.target.value as Op;
            replace(source ? setOperator(row, source, op) : { ...row, op });
          }}
        >
          {!ops.includes(row.op) && <option value={row.op}>{OP_TEXT[row.op] ?? row.op}</option>}
          {ops.map((op) => (
            <option key={op} value={op}>
              {OP_TEXT[op]}
            </option>
          ))}
        </select>
        {field && field.kind !== "none" && (
          <ValueInput
            field={field}
            value={row.value}
            onChange={(v) => replace(withValue(row, v))}
            suggestions={scope.values(row.source)}
          />
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label="Remove condition"
          onClick={() => change(removeItem(root, path))}
        >
          ✕
        </Button>
      </div>
      {issue && <p className="text-xs text-destructive">{ISSUE_TEXT[issue]}</p>}
    </li>
  );
}

function ReadOnlyView({ item, path, scope }: { item: ReadOnlyItem; path: number[]; scope: Scope }) {
  const { root, change, sources, names } = scope;
  const [first] = sources;
  return (
    <li className="grid gap-1 rounded-md border border-dashed p-2" aria-label="Read-only condition">
      <p className="text-sm">{conditionText(item.condition, names)}</p>
      <p className="text-xs text-muted-foreground">
        {READONLY_TEXT[item.reason]} It is kept as it is; edit it in the JSON file or replace it.
      </p>
      <div className="flex gap-2">
        {first && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => change(replaceItem(root, path, newRow(first)))}
          >
            Replace
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => change(removeItem(root, path))}
        >
          Remove
        </Button>
      </div>
    </li>
  );
}

function GroupView({
  group,
  path,
  scope,
}: {
  group: ConditionGroup;
  path: number[];
  scope: Scope;
}) {
  const { root, change, sources } = scope;
  const [first] = sources;
  const nested = path.length > 0;
  const showMode = nested || group.items.length > 1 || !root.bare;
  return (
    <fieldset
      aria-label={nested ? "Group" : "Conditions"}
      className={nested ? "grid gap-2 rounded-md border-l-2 border-primary/40 pl-3" : "grid gap-2"}
    >
      {showMode && (
        <div className="flex items-center gap-2">
          <select
            aria-label="Match"
            className="h-8 rounded-md border bg-transparent px-2 text-sm"
            value={group.mode}
            onChange={(e) => change(setMode(root, path, e.target.value as GroupMode))}
          >
            <option value="all">All of</option>
            <option value="any">Any of</option>
          </select>
          {nested && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => change(removeItem(root, path))}
            >
              Remove group
            </Button>
          )}
        </div>
      )}
      <ul className="grid gap-2">
        {group.items.map((item, i) => (
          // Items have no ids of their own: the position is the identity, as in the document.
          // biome-ignore lint/suspicious/noArrayIndexKey: see above
          <Item key={i} item={item} path={[...path, i]} scope={scope} />
        ))}
      </ul>
      {first && (
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => change(addItem(root, path, newRow(first)))}
          >
            + condition
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!canAddGroup(path)}
            title={canAddGroup(path) ? undefined : "Groups nest at most three levels"}
            onClick={() =>
              change(addItem(root, path, { kind: "group", mode: "any", items: [newRow(first)] }))
            }
          >
            + group
          </Button>
        </div>
      )}
    </fieldset>
  );
}

function Item({ item, path, scope }: { item: EditorItem; path: number[]; scope: Scope }) {
  if (item.kind === "row") return <RowView row={item} path={path} scope={scope} />;
  if (item.kind === "readonly") return <ReadOnlyView item={item} path={path} scope={scope} />;
  return (
    <li>
      <GroupView group={item} path={path} scope={scope} />
    </li>
  );
}

/** The condition in words, sources and values emphasized. */
export function InWords({ parts }: { parts: readonly TextPart[] }) {
  return (
    <output className="block text-sm text-muted-foreground" aria-label="In words">
      {parts.map((p, i) =>
        p.kind === "plain" ? (
          p.text
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts have no identity but their order
          <strong key={i} className={p.kind === "value" ? "text-foreground" : "italic"}>
            {p.text}
          </strong>
        ),
      )}
    </output>
  );
}

const sameJson = (a: unknown, b: unknown) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The editor of the condition at `place` of `template`. `condition` is the field of the draft as
 * it is; `onChange` gets the condition to save (`undefined` — remove the field).
 */
export function ConditionEditor({
  title,
  kind,
  place,
  template,
  condition,
  onChange,
}: {
  title: string;
  kind: PlaceKind;
  place: ConditionPlace;
  template: Template;
  condition: unknown;
  onChange: (condition: Condition | undefined) => void;
}) {
  const { catalog } = useBuilder();
  const names = useMemo(() => conditionNames(template), [template]);
  const sources = useMemo(
    () => availableSources(template, place, catalog),
    [template, place, catalog],
  );
  const [root, setRoot] = useState(() => fromCondition(condition as Condition | undefined, names));
  const emitted = useRef<unknown>(condition);
  // The draft changed elsewhere (undo, reload): open what it has now.
  useEffect(() => {
    if (sameJson(condition, emitted.current)) return;
    emitted.current = condition;
    setRoot(fromCondition(condition as Condition | undefined, names));
  }, [condition, names]);

  const scope: Scope = {
    sources,
    names,
    root,
    values: (s) =>
      (s.kind === "attr"
        ? catalog.outletValues.get(s.key)
        : s.kind === "product_attr"
          ? catalog.productValues.get(s.key)
          : undefined) ?? [],
    change: (next) => {
      setRoot(next);
      const saved = toCondition(next);
      emitted.current = saved;
      onChange(saved);
    },
  };
  const [first] = sources;
  const saved = toCondition(root);
  return (
    <Section title={title}>
      {root.items.length === 0 ? (
        first && (
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => scope.change(addItem(root, [], newRow(first)))}
            >
              + condition
            </Button>
          </div>
        )
      ) : (
        <GroupView group={root} path={[]} scope={scope} />
      )}
      <InWords parts={describePlace(kind, saved, names)} />
    </Section>
  );
}
