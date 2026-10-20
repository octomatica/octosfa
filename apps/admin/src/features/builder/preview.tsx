// Column «Preview» of the visit builder (task 2.10, RFC-4 «Предпросмотр»): the visit in a phone
// frame, 390 px. A test outlet of the project gives the attributes and the assortment, answers are
// typed in place, and the evaluator of `@sfa/config` shows and hides blocks and questions as the
// phone does. Nothing is saved.
import type { Answer, Question, Template } from "@sfa/config";
import { visibilityKey } from "@sfa/config";
import { useCallback, useId, useMemo, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SEARCH_DELAY_MS, useDebounced } from "@/features/list-controls";
import { useOutletAssortment, useOutlets } from "@/features/queries";
import { locate } from "@/lib/builder/document";
import {
  answerOf,
  type Outlet,
  outletAttributes,
  type PreviewProduct,
  previewVisit,
  setAnswer,
} from "@/lib/builder/preview";
import { useBuilder } from "./context";

/** Outlets offered as test outlets at a time; the search finds the others. */
export const OUTLET_CHOICES = 50;

const NO_ANSWERS: Answer[] = [];

/** SKU rows shown per block: enough to try the conditions, light enough for a long matrix. */
export const PREVIEW_PRODUCTS = 20;

type Change = (value: unknown) => void;

const inputClass = "h-9 w-full rounded-md border bg-transparent px-2 text-sm";

function BooleanInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: unknown;
  onChange: Change;
}) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-4">
      {[
        { text: "Yes", v: true },
        { text: "No", v: false },
      ].map((o) => (
        <label key={o.text} className="flex items-center gap-1 text-sm">
          <input type="radio" name={name} checked={value === o.v} onChange={() => onChange(o.v)} />
          {o.text}
        </label>
      ))}
    </div>
  );
}

const text = (v: unknown) => (typeof v === "string" ? v : "");
const orNone = (v: string) => (v === "" ? undefined : v);

function DateRangeInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: unknown;
  onChange: Change;
}) {
  const range = (typeof value === "object" && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  const set = (side: "from" | "to", v: string) => {
    const next = { from: text(range.from), to: text(range.to), [side]: v };
    onChange(next.from === "" && next.to === "" ? undefined : next);
  };
  return (
    <div className="grid grid-cols-2 gap-2">
      <Input
        type="date"
        aria-label={`${label}: from`}
        value={text(range.from)}
        onChange={(e) => set("from", e.target.value)}
      />
      <Input
        type="date"
        aria-label={`${label}: to`}
        value={text(range.to)}
        onChange={(e) => set("to", e.target.value)}
      />
    </div>
  );
}

function MultiInput({
  q,
  value,
  onChange,
}: {
  q: Question & { type: "multiselect" };
  value: unknown;
  onChange: Change;
}) {
  const chosen = Array.isArray(value) ? (value as string[]) : [];
  return (
    <fieldset aria-label={q.label} className="grid gap-1">
      {q.options.map((o) => (
        <label key={o.key} className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={chosen.includes(o.key)}
            onChange={(e) => {
              const next = e.target.checked
                ? [...chosen, o.key]
                : chosen.filter((k) => k !== o.key);
              onChange(next.length === 0 ? undefined : next);
            }}
          />
          {o.label}
        </label>
      ))}
    </fieldset>
  );
}

function PhotoInput({ value, onChange }: { value: unknown; onChange: Change }) {
  const photos = Array.isArray(value) ? value.length : 0;
  return (
    <div className="flex items-center gap-2 text-sm">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onChange([...Array(photos + 1).keys()].map((i) => `preview-photo-${i + 1}`))}
      >
        Add a test photo
      </Button>
      <span className="text-muted-foreground">
        {photos === 0
          ? "The camera opens on the phone."
          : `${photos} photo${photos === 1 ? "" : "s"}`}
      </span>
      {photos > 0 && (
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange(undefined)}>
          Remove
        </Button>
      )}
    </div>
  );
}

/** The answer field of a question by its type: simple controls, a photo is a stand-in. */
function AnswerInput({ q, value, onChange }: { q: Question; value: unknown; onChange: Change }) {
  switch (q.type) {
    case "boolean":
      return <BooleanInput label={q.label} value={value} onChange={onChange} />;
    case "number":
    case "money":
      return (
        <Input
          aria-label={q.label}
          inputMode="decimal"
          value={text(value)}
          onChange={(e) => onChange(orNone(e.target.value.trim()))}
        />
      );
    case "date":
      return (
        <Input
          type="date"
          aria-label={q.label}
          value={text(value)}
          onChange={(e) => onChange(orNone(e.target.value))}
        />
      );
    case "select":
      return (
        <select
          aria-label={q.label}
          className={inputClass}
          value={text(value)}
          onChange={(e) => onChange(orNone(e.target.value))}
        >
          <option value="">Choose…</option>
          {q.options.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label}
            </option>
          ))}
        </select>
      );
    case "multiselect":
      return <MultiInput q={q} value={value} onChange={onChange} />;
    case "photo":
      return <PhotoInput value={value} onChange={onChange} />;
    case "daterange":
      return <DateRangeInput label={q.label} value={value} onChange={onChange} />;
    default:
      return (
        <Input
          aria-label={q.label}
          value={text(value)}
          onChange={(e) => onChange(orNone(e.target.value))}
        />
      );
  }
}

function QuestionView({
  q,
  product,
  answers,
  setAnswers,
}: {
  q: Question;
  product: string | null;
  answers: readonly Answer[];
  setAnswers: (change: (answers: Answer[]) => Answer[]) => void;
}) {
  return (
    <fieldset className="grid gap-1" aria-label={`Question ${q.label || q.key}`}>
      <p className="text-sm font-medium">
        {q.label || q.key}
        {q.required && <span className="text-destructive"> *</span>}
      </p>
      {q.hint && <p className="text-xs text-muted-foreground">{q.hint}</p>}
      <AnswerInput
        q={q}
        value={answerOf(answers, q.key, product)}
        onChange={(v) => setAnswers((a) => setAnswer(a, q.key, product, v))}
      />
    </fieldset>
  );
}

function ProductRows({
  block,
  ids,
  products,
  visible,
  answers,
  setAnswers,
  hasOutlet,
}: {
  block: Template["blocks"][number];
  /** Builder ids of its questions, in order: keys of a draft may repeat. */
  ids: readonly string[];
  products: readonly PreviewProduct[];
  visible: Record<string, boolean>;
  answers: readonly Answer[];
  setAnswers: (change: (answers: Answer[]) => Answer[]) => void;
  hasOutlet: boolean;
}) {
  if (products.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {hasOutlet
          ? "No SKU of the list at this outlet."
          : "Choose a test outlet to see the SKU of its assortment."}
      </p>
    );
  }
  return (
    <>
      {products.slice(0, PREVIEW_PRODUCTS).map((p) => (
        <fieldset
          key={p.id}
          aria-label={`SKU ${p.name}`}
          className="grid gap-2 rounded-md border p-2"
        >
          <p className="text-sm font-semibold">
            {p.name} <span className="font-normal text-muted-foreground">{p.code}</span>
          </p>
          {block.questions.map((q, qi) =>
            visible[visibilityKey(q.key, p.id)] ? (
              <QuestionView
                key={ids[qi]}
                q={q}
                product={p.id}
                answers={answers}
                setAnswers={setAnswers}
              />
            ) : null,
          )}
        </fieldset>
      ))}
      {products.length > PREVIEW_PRODUCTS && (
        <p className="text-xs text-muted-foreground">
          and {products.length - PREVIEW_PRODUCTS} more SKU ({products.length} in all).
        </p>
      )}
    </>
  );
}

/** The preview of the template of the selected node (none — the first template). */
export function Preview() {
  const { doc, config, projectId, selected } = useBuilder();
  const at = selected ? locate(doc, selected) : undefined;
  const index = at ? doc.templates.indexOf(at.template) : 0;
  const template = config.templates[index];
  const nodes = doc.templates[index];
  /** The chosen test outlet is kept as it was found: another search does not drop it. */
  const [outlet, setOutlet] = useState<Outlet>();
  const [find, setFind] = useState("");
  // Answers belong to one template: another template starts with none.
  const [answered, setAnswered] = useState<{ index: number; answers: Answer[] }>({
    index,
    answers: [],
  });
  // Adjusting state while rendering (React: «storing information from previous renders»).
  if (answered.index !== index) setAnswered({ index, answers: [] });
  const answers = answered.index === index ? answered.answers : NO_ANSWERS;
  const setAnswers = useCallback(
    (change: (answers: Answer[]) => Answer[]) =>
      setAnswered((a) => ({ index, answers: change(a.index === index ? a.answers : []) })),
    [index],
  );
  // The whole project is searched on the server (code, name, address, city), as on the outlets
  // screen; without a search — its first page.
  const search = useDebounced(find, SEARCH_DELAY_MS);
  const found = useOutlets(projectId, {
    search,
    unassigned: false,
    offset: 0,
    limit: OUTLET_CHOICES,
  });
  const outlets = found.data?.outlets ?? [];
  const total = found.data?.total ?? 0;
  const shown = outlet && !outlets.some((o) => o.id === outlet.id) ? [outlet, ...outlets] : outlets;
  const assortment = useOutletAssortment(projectId, outlet?.id ?? "", outlet !== undefined);
  const attrs = useMemo(() => (outlet ? outletAttributes(outlet) : {}), [outlet]);

  const result = useMemo(
    () => (template ? previewVisit(template, attrs, assortment.data ?? [], answers) : undefined),
    [template, attrs, assortment.data, answers],
  );
  const attributesText = Object.entries(attrs)
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(" · ");

  return (
    <div className="grid gap-3">
      <div className="grid gap-1.5">
        <Input
          aria-label="Search outlets"
          placeholder="Find an outlet by code or name"
          value={find}
          onChange={(e) => setFind(e.target.value)}
        />
        <select
          aria-label="Test outlet"
          className={inputClass}
          value={outlet?.id ?? ""}
          onChange={(e) => setOutlet(shown.find((o) => o.id === e.target.value))}
        >
          <option value="">No outlet: no attributes, no SKU</option>
          {shown.map((o) => (
            <option key={o.id} value={o.id}>
              {o.external_code} · {o.name}
            </option>
          ))}
        </select>
        {outlet && (
          <p className="text-xs text-muted-foreground">
            {attributesText ? `Attributes: ${attributesText}` : "The outlet has no attributes."}
          </p>
        )}
        {found.data && total === 0 && search.trim() === "" && (
          <p className="text-xs text-muted-foreground">
            The project has no outlets yet: conditions by outlet attributes see no values.
          </p>
        )}
        {found.data && total === 0 && search.trim() !== "" && (
          <p className="text-xs text-muted-foreground">No outlet matches the search.</p>
        )}
        {total > outlets.length && (
          <p className="text-xs text-muted-foreground">
            {outlets.length} of {total} outlets: search to find another.
          </p>
        )}
      </div>
      <section
        className="mx-auto w-full rounded-[2rem] border-[6px] border-foreground/80 bg-background p-1 shadow-sm"
        aria-label="Phone"
      >
        <div className="mx-auto mb-1 h-1.5 w-16 rounded-full bg-foreground/30" aria-hidden />
        <div className="grid max-h-[720px] content-start gap-3 overflow-y-auto rounded-[1.5rem] p-3">
          {!template ? (
            <p className="text-sm text-muted-foreground">No template yet.</p>
          ) : !result?.ok ? (
            <Alert variant="destructive">
              A condition of the draft cannot be evaluated. Publish lists what to fix.
            </Alert>
          ) : (
            <>
              <p className="text-base font-semibold">{template.title || template.key}</p>
              {!result.applies &&
                (outlet ? (
                  <Alert>
                    This template is not offered at this outlet («Applies to»). The visit below is
                    only for trying it.
                  </Alert>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Choose a test outlet to check «Applies to».
                  </p>
                ))}
              {outlet && assortment.isPending && (
                <p className="text-xs text-muted-foreground">Loading the assortment…</p>
              )}
              {template.blocks.map((block, bi) =>
                result.visibility[block.key] ? (
                  <section
                    key={nodes?.blocks[bi]?.id}
                    aria-label={`Preview block ${block.title || block.key}`}
                    className="grid gap-2"
                  >
                    <h3 className="border-b pb-1 text-sm font-semibold">
                      {block.title || block.key}
                      {block.required && <span className="text-destructive"> *</span>}
                    </h3>
                    {block.repeat.mode === "per_product" ? (
                      <ProductRows
                        block={block}
                        ids={nodes?.blocks[bi]?.questions.map((n) => n.id) ?? []}
                        products={result.snapshots[block.key] ?? []}
                        visible={result.visibility}
                        answers={answers}
                        setAnswers={setAnswers}
                        hasOutlet={outlet !== undefined}
                      />
                    ) : (
                      block.questions.map((q, qi) =>
                        result.visibility[q.key] ? (
                          <QuestionView
                            key={nodes?.blocks[bi]?.questions[qi]?.id}
                            q={q}
                            product={null}
                            answers={answers}
                            setAnswers={setAnswers}
                          />
                        ) : null,
                      )
                    )}
                  </section>
                ) : null,
              )}
            </>
          )}
        </div>
      </section>
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={answers.length === 0}
          onClick={() => setAnswers(() => [])}
        >
          Clear answers
        </Button>
      </div>
    </div>
  );
}
