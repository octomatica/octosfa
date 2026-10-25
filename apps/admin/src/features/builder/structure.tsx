// Column «Structure» of the visit builder (task 2.9, RFC-4): the tree «template → blocks →
// questions»; blocks and questions are dragged (dnd-kit) within a block and between blocks of a
// template; «+ block», «+ question», «+ template».
import {
  type CollisionDetection,
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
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
import type { ReactNode } from "react";
import { DragIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { t, useT } from "@/i18n";
import {
  addBlock,
  addQuestion,
  addTemplate,
  applyDrop,
  type BlockNode,
  blockEndId,
  canDrop,
  nodeName,
  type QuestionNode,
  type TemplateNode,
} from "@/lib/builder/document";
import { QUESTION_TYPES } from "@/lib/builder/question-types";
import { cn } from "@/lib/utils";
import { useBuilder } from "./context";

const typeLabel = (type: unknown) => QUESTION_TYPES.find((q) => q.type === type)?.label ?? "?";

function NodeButton({
  id,
  children,
  label,
  title,
}: {
  id: string;
  children: ReactNode;
  label: string;
  title?: string;
}) {
  const { selected, select } = useBuilder();
  return (
    <button
      type="button"
      aria-label={label}
      title={title}
      aria-current={selected === id ? "true" : undefined}
      className={cn(
        "min-w-0 flex-1 truncate rounded px-1 py-0.5 text-left text-sm hover:bg-muted",
        selected === id && "bg-muted font-medium",
      )}
      onClick={() => select(id)}
    >
      {children}
    </button>
  );
}

/** Drag handle of a sortable node. */
function Handle({ name, sortable }: { name: string; sortable: ReturnType<typeof useSortable> }) {
  return (
    <button
      type="button"
      className="cursor-grab touch-none px-1 text-muted-foreground"
      aria-label={t().builder.drag(name)}
      title={t().builder.drag(name)}
      {...sortable.attributes}
      {...sortable.listeners}
    >
      <DragIcon className="size-4" />
    </button>
  );
}

const sortableStyle = (s: ReturnType<typeof useSortable>) => ({
  transform: CSS.Translate.toString(s.transform),
  transition: s.transition,
  opacity: s.isDragging ? 0.5 : undefined,
});

function QuestionItem({ question }: { question: QuestionNode }) {
  const sortable = useSortable({ id: question.id });
  const name = nodeName(question);
  return (
    <li ref={sortable.setNodeRef} style={sortableStyle(sortable)} className="flex items-center">
      <Handle name={name} sortable={sortable} />
      <NodeButton
        id={question.id}
        label={t().builder.questionOf(name)}
        title={`${name} · ${typeLabel(question.data.type)}`}
      >
        {name}
        <span className="ml-1 text-xs text-muted-foreground">
          · {typeLabel(question.data.type)}
        </span>
      </NodeButton>
    </li>
  );
}

/** Where a question lands after the last one of a block (an empty block too). */
function BlockEnd({ blockId }: { blockId: string }) {
  const { setNodeRef, isOver } = useDroppable({ id: blockEndId(blockId) });
  return (
    <li ref={setNodeRef} aria-hidden className={cn("h-2 rounded", isOver && "bg-primary/30")} />
  );
}

function BlockItem({ block }: { block: BlockNode }) {
  const { add, published } = useBuilder();
  const sortable = useSortable({ id: block.id });
  const name = nodeName(block);
  const perProduct =
    typeof block.data.repeat === "object" &&
    (block.data.repeat as { mode?: unknown } | null)?.mode === "per_product";
  const b = useT().builder;
  return (
    <li
      ref={sortable.setNodeRef}
      style={sortableStyle(sortable)}
      className="grid grid-cols-1 gap-0.5"
    >
      <div className="flex items-center">
        <Handle name={name} sortable={sortable} />
        <NodeButton id={block.id} label={b.blockOf(name)}>
          <span className="font-medium">{name}</span>
          {perProduct && <span className="ml-1 text-xs text-muted-foreground">{b.perSku}</span>}
        </NodeButton>
      </div>
      <ul className="ml-5 grid grid-cols-1 gap-0.5 border-l pl-2" aria-label={b.questionsOf(name)}>
        <SortableContext
          items={block.questions.map((q) => q.id)}
          strategy={verticalListSortingStrategy}
        >
          {block.questions.map((q) => (
            <QuestionItem key={q.id} question={q} />
          ))}
        </SortableContext>
        <BlockEnd blockId={block.id} />
        <li>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            aria-label={b.addQuestionTo(name)}
            onClick={() => add((d) => addQuestion(d, block.id, published))}
          >
            {b.addQuestion}
          </Button>
        </li>
      </ul>
    </li>
  );
}

function TemplateItem({ template }: { template: TemplateNode }) {
  const { add, published } = useBuilder();
  const name = nodeName(template);
  const b = useT().builder;
  return (
    <li className="grid grid-cols-1 gap-1">
      <NodeButton id={template.id} label={b.templateOf(name)}>
        <span className="font-semibold">{name}</span>
      </NodeButton>
      <ul className="grid grid-cols-1 gap-1" aria-label={b.blocksOf(name)}>
        <SortableContext
          items={template.blocks.map((b) => b.id)}
          strategy={verticalListSortingStrategy}
        >
          {template.blocks.map((b) => (
            <BlockItem key={b.id} block={b} />
          ))}
        </SortableContext>
      </ul>
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={b.addBlockTo(name)}
          onClick={() => add((d) => addBlock(d, template.id, published))}
        >
          {b.addBlock}
        </Button>
      </div>
    </li>
  );
}

/** The tree of the draft. */
export function Structure() {
  const { doc, restructure, add, published } = useBuilder();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  // A node is dropped only where it may land: blocks among blocks, questions among questions and
  // block ends of the same template.
  const collisionDetection: CollisionDetection = (args) =>
    closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter((c) =>
        canDrop(doc, String(args.active.id), String(c.id)),
      ),
    });
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over) restructure((d) => applyDrop(d, String(active.id), String(over.id)));
  };
  const b = useT().builder;
  return (
    <nav aria-label={b.structure} className="grid grid-cols-1 content-start gap-3">
      <h2 className="text-sm font-semibold">{b.structure}</h2>
      <DndContext sensors={sensors} collisionDetection={collisionDetection} onDragEnd={onDragEnd}>
        <ul className="grid grid-cols-1 gap-4">
          {doc.templates.map((template) => (
            <TemplateItem key={template.id} template={template} />
          ))}
        </ul>
      </DndContext>
      {doc.templates.length === 0 && (
        <p className="text-sm text-muted-foreground">{b.noTemplates}</p>
      )}
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => add((d) => addTemplate(d, published))}
        >
          {b.addTemplate}
        </Button>
      </div>
    </nav>
  );
}
