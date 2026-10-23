// Column «Editor» of the visit builder (task 2.9, RFC-4 «Конструктор визита»): fields of the
// selected template, block or question; conditions in the condition editor (task 2.10).
import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { Template } from "@sfa/config";
import { AddIcon, DeleteIcon, DragIcon, RemoveIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import {
  addOption,
  applyDrop,
  type BlockNode,
  isKeyEditable,
  isTypeEditable,
  type Json,
  type Located,
  locate,
  nodeName,
  type OptionNode,
  type QuestionNode,
  removeNode,
  setKey,
  setQuestionType,
  setRepeat,
  setText,
  type TemplateNode,
  takenKeys,
  updateNode,
} from "@/lib/builder/document";
import {
  hasOptions,
  isQuestionType,
  type ParamSpec,
  paramError,
  QUESTION_PARAMS,
  QUESTION_TYPES,
} from "@/lib/builder/question-types";
import { ConditionEditor } from "./condition-editor";
import { useBuilder } from "./context";
import { CheckField, KeyField, NumberField, Section, SelectField, TextField } from "./fields";

const isObject = (v: unknown): v is Json =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** The template of `node` as the condition editor reads it (`looseConfig`). */
function useLooseTemplate(template: TemplateNode) {
  const { doc, config } = useBuilder();
  const index = doc.templates.indexOf(template);
  return config.templates[index] ?? ({ key: "", title: "", blocks: [] } as unknown as Template);
}

/** Title (or label) and key of any node; the key follows the text of a new node. */
function Naming({ id, data, field }: { id: string; data: Json; field: "title" | "label" }) {
  const { doc, edit, published } = useBuilder();
  const b = useT().builder;
  const text = field === "label" ? data.label : data.title;
  return (
    <>
      <TextField
        label={field === "label" ? b.textField : b.titleField}
        value={text}
        keepEmpty
        onChange={(v) => edit((d) => setText(d, id, v ?? "", published))}
        {...(typeof text === "string" && text.trim() !== "" ? {} : { error: b.enterText })}
      />
      <KeyField
        value={data.key}
        editable={isKeyEditable(doc, id, published)}
        taken={takenKeys(doc, id)}
        onChange={(key) => edit((d) => setKey(d, id, key))}
      />
    </>
  );
}

function DeleteButton({
  id,
  what,
  parent,
}: {
  id: string;
  what: "template" | "block" | "question";
  parent?: string | undefined;
}) {
  const { restructure, select } = useBuilder();
  const b = useT().builder;
  return (
    <div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="text-destructive"
        onClick={() => {
          restructure((d) => removeNode(d, id));
          select(parent);
        }}
      >
        <DeleteIcon className="size-4" />
        {b.delete[what]}
      </Button>
    </div>
  );
}

function TemplateEditor({ template, root }: { template: TemplateNode; root: Json }) {
  const { edit } = useBuilder();
  const loose = useLooseTemplate(template);
  const { id, data } = template;
  const update = (patch: Json) => edit((d) => updateNode(d, id, patch));
  const gps = isObject(data.gps) ? data.gps : undefined;
  const duration = isObject(data.duration) ? data.duration : undefined;
  /** `gps` with a change; required off and no radius — no GPS settings at all. */
  const setGps = (patch: Json) => {
    const next: Json = { required: gps?.required === true, ...gps, ...patch };
    if (next.radius_m === undefined) delete next.radius_m;
    update({ gps: next.required === false && next.radius_m === undefined ? undefined : next });
  };
  const setDuration = (patch: Json) => {
    const next: Json = { ...duration, ...patch };
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
    update({ duration: Object.keys(next).length === 0 ? undefined : next });
  };
  const b = useT().builder;
  return (
    <>
      <Section title={b.template}>
        <Naming id={id} data={data} field="title" />
        <CheckField
          label={b.allowUnplanned}
          checked={data.allow_unplanned === true}
          onChange={(v) => update({ allow_unplanned: v })}
          hint={b.allowUnplannedHint}
        />
      </Section>
      <Section title={b.gps}>
        <CheckField
          label={b.requireGps}
          checked={gps?.required === true}
          onChange={(required) => setGps({ required })}
        />
        <NumberField
          label={b.radius}
          value={gps?.radius_m}
          integer
          min={1}
          hint={b.radiusHint}
          onChange={(radius_m) => setGps({ radius_m })}
        />
      </Section>
      <Section title={b.duration}>
        <div className="grid grid-cols-2 gap-3">
          <NumberField
            label={b.minMinutes}
            value={duration?.min_minutes}
            integer
            min={0}
            onChange={(min_minutes) => setDuration({ min_minutes })}
          />
          <NumberField
            label={b.maxMinutes}
            value={duration?.max_minutes}
            integer
            min={1}
            onChange={(max_minutes) => setDuration({ max_minutes })}
          />
        </div>
        <p className="text-xs text-muted-foreground">{b.durationHint}</p>
      </Section>
      <ConditionEditor
        title={b.appliesTo}
        kind="applies_to"
        place={{ kind: "applies_to" }}
        template={loose}
        condition={data.applies_to}
        onChange={(applies_to) => update({ applies_to })}
      />
      <Section title={b.allTemplates}>
        <TextField
          label={b.currency}
          value={root.currency}
          keepEmpty
          hint={b.currencyHint}
          error={
            typeof root.currency === "string" && /^[A-Z]{3}$/.test(root.currency)
              ? undefined
              : b.currencyError
          }
          onChange={(v) => edit((d) => ({ ...d, root: { ...d.root, currency: v ?? "" } }))}
        />
      </Section>
      <DeleteButton id={id} what="template" />
    </>
  );
}

function BlockEditor({ block, at }: { block: BlockNode; at: Located }) {
  const { edit, lists } = useBuilder();
  const loose = useLooseTemplate(at.template);
  const { id, data } = block;
  const repeat = isObject(data.repeat) ? data.repeat : {};
  const perProduct = repeat.mode === "per_product";
  const list = typeof repeat.product_list === "string" ? repeat.product_list : "";
  const b = useT().builder;
  const listOptions = [
    { value: "", label: b.chooseList },
    ...lists
      .filter((l) => l.active || l.key === list)
      .map((l) => ({ value: l.key, label: b.listOption(l.name, l.kind, l.size) })),
    ...(list && !lists.some((l) => l.key === list)
      ? [{ value: list, label: b.notInProject(list) }]
      : []),
  ];
  return (
    <>
      <Section title={b.block}>
        <Naming id={id} data={data} field="title" />
        <CheckField
          label={b.required}
          checked={data.required === true}
          onChange={(required) => edit((d) => updateNode(d, id, { required }))}
          hint={b.blockRequiredHint}
        />
        <SelectField
          label={b.askedHow}
          value={perProduct ? "per_product" : "single"}
          options={[
            { value: "single", label: b.once },
            { value: "per_product", label: b.perProduct },
          ]}
          onChange={(mode) =>
            edit((d) => setRepeat(d, id, mode === "per_product" ? "per_product" : "single", list))
          }
        />
        {perProduct && (
          <SelectField
            label={b.skuList}
            value={list}
            options={listOptions}
            onChange={(key) => edit((d) => setRepeat(d, id, "per_product", key))}
            hint={b.skuListHint}
            {...(list ? {} : { error: b.chooseList })}
          />
        )}
      </Section>
      {perProduct && (
        <ConditionEditor
          title={b.productFilter}
          kind="product_filter"
          place={{ kind: "product_filter" }}
          template={loose}
          condition={repeat.product_filter}
          onChange={(product_filter) => {
            const next: Json = { ...repeat, product_filter };
            if (product_filter === undefined) delete next.product_filter;
            edit((d) => updateNode(d, id, { repeat: next }));
          }}
        />
      )}
      <ConditionEditor
        title={b.showIf}
        kind="visible_if"
        place={{ kind: "block", block: at.index }}
        template={loose}
        condition={data.visible_if}
        onChange={(visible_if) => edit((d) => updateNode(d, id, { visible_if }))}
      />
      <DeleteButton id={id} what="block" parent={at.template.id} />
    </>
  );
}

function ParamField({ spec, data, id }: { spec: ParamSpec; data: Json; id: string }) {
  const { edit } = useBuilder();
  const set = (value: unknown) => edit((d) => updateNode(d, id, { [spec.name]: value }));
  const value = data[spec.name];
  const hint = spec.hint ? { hint: spec.hint } : {};
  switch (spec.kind) {
    case "boolean":
      return (
        <CheckField
          label={spec.label}
          checked={value === true}
          onChange={(v) => set(v)}
          {...hint}
        />
      );
    case "number":
    case "integer":
      return (
        <NumberField
          label={spec.label}
          value={value}
          integer={spec.kind === "integer"}
          min={spec.min}
          onChange={set}
          {...hint}
        />
      );
    default:
      return (
        <TextField
          label={spec.label}
          value={value}
          onChange={set}
          error={typeof value === "string" ? paramError(spec.kind, value) : undefined}
          {...hint}
        />
      );
  }
}

function SortableOption({ option, question }: { option: OptionNode; question: QuestionNode }) {
  const { doc, edit, published } = useBuilder();
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: option.id,
  });
  const name = nodeName(option);
  const b = useT().builder;
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className="grid grid-cols-[auto_1fr_1fr_auto] items-start gap-2 rounded-md border bg-background p-2"
      aria-label={b.optionOf(name)}
    >
      <button
        type="button"
        className="mt-7 cursor-grab px-1 text-muted-foreground"
        aria-label={b.dragOption(name)}
        title={b.dragOption(name)}
        {...attributes}
        {...listeners}
      >
        <DragIcon className="size-4" />
      </button>
      <TextField
        label={b.optionText}
        value={option.data.label}
        keepEmpty
        onChange={(v) => edit((d) => setText(d, option.id, v ?? "", published))}
      />
      <KeyField
        label={b.optionKey}
        value={option.data.key}
        editable={isKeyEditable(doc, option.id, published)}
        taken={takenKeys(doc, option.id)}
        onChange={(key) => edit((d) => setKey(d, option.id, key))}
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="mt-6"
        aria-label={b.deleteOption(name)}
        title={b.deleteOption(name)}
        disabled={(question.options?.length ?? 0) <= 1}
        onClick={() => edit((d) => removeNode(d, option.id))}
      >
        <RemoveIcon className="size-4" />
      </Button>
    </li>
  );
}

/** Options of a select or multiselect question, in order; reordered by dragging. */
function OptionsEditor({ question }: { question: QuestionNode }) {
  const { edit, published } = useBuilder();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const options = question.options ?? [];
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over) edit((d) => applyDrop(d, String(active.id), String(over.id)));
  };
  const b = useT().builder;
  return (
    <Section title={b.options}>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={options.map((o) => o.id)} strategy={verticalListSortingStrategy}>
          <ul className="grid gap-2" aria-label={b.options}>
            {options.map((o) => (
              <SortableOption key={o.id} option={o} question={question} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => edit((d) => addOption(d, question.id, published).doc)}
        >
          <AddIcon className="size-4" />
          {b.addOption}
        </Button>
      </div>
    </Section>
  );
}

function QuestionEditor({ question, at }: { question: QuestionNode; at: Located }) {
  const { doc, edit, published } = useBuilder();
  const loose = useLooseTemplate(at.template);
  const { id, data } = question;
  const type = data.type;
  const known = isQuestionType(type);
  const typeEditable = isTypeEditable(doc, id, published);
  const b = useT().builder;
  const typeOptions = [
    ...QUESTION_TYPES.map((q) => ({ value: q.type, label: q.label })),
    ...(known ? [] : [{ value: String(type ?? ""), label: b.unknownType(String(type ?? "")) }]),
  ];
  return (
    <>
      <Section title={b.question}>
        <Naming id={id} data={data} field="label" />
        <SelectField
          label={b.type}
          value={String(type ?? "")}
          options={typeOptions}
          disabled={!typeEditable}
          onChange={(next) => {
            if (isQuestionType(next)) edit((d) => setQuestionType(d, id, next, published));
          }}
          {...(known ? {} : { error: b.chooseType })}
          {...(typeEditable ? {} : { hint: b.typePublished })}
        />
        <CheckField
          label={b.required}
          checked={data.required === true}
          onChange={(required) => edit((d) => updateNode(d, id, { required }))}
        />
        <TextField
          label={b.hint}
          value={data.hint}
          onChange={(hint) => edit((d) => updateNode(d, id, { hint }))}
          hint={b.hintHint}
        />
      </Section>
      {known && QUESTION_PARAMS[type].length > 0 && (
        <Section title={b.parameters}>
          {QUESTION_PARAMS[type].map((spec) => (
            <ParamField key={spec.name} spec={spec} data={data} id={id} />
          ))}
        </Section>
      )}
      {hasOptions(type) && <OptionsEditor question={question} />}
      <ConditionEditor
        title={b.showIf}
        kind="visible_if"
        place={{
          kind: "question",
          block: at.block ? at.template.blocks.indexOf(at.block) : -1,
          question: at.index,
        }}
        template={loose}
        condition={data.visible_if}
        onChange={(visible_if) => edit((d) => updateNode(d, id, { visible_if }))}
      />
      <DeleteButton id={id} what="question" parent={at.block?.id} />
    </>
  );
}

/** Fields of the selected node; nothing selected — a hint. */
export function NodeEditor() {
  const { doc, selected } = useBuilder();
  const at = selected ? locate(doc, selected) : undefined;
  const b = useT().builder;
  if (!at) return <p className="text-sm text-muted-foreground">{b.selectNode}</p>;
  // A new node gets fresh inputs: half-typed numbers do not carry over to it.
  return (
    <div key={selected} className="grid content-start gap-6">
      {editorOf(at, doc.root)}
    </div>
  );
}

function editorOf(at: Located, root: Json) {
  switch (at.kind) {
    case "template":
      return <TemplateEditor template={at.template} root={root} />;
    case "block":
      return at.block ? <BlockEditor block={at.block} at={at} /> : null;
    default:
      return at.question ? <QuestionEditor question={at.question} at={at} /> : null;
  }
}
