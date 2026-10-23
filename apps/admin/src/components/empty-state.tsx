import type { ComponentType, ReactNode } from "react";

/**
 * «Nothing here yet» of a list or a report (ADR-0099): the section's icon above the text; a search or
 * filters that found nothing take `NoMatchIcon`.
 */
export function EmptyState({
  icon: Icon,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  children: ReactNode;
}) {
  return (
    <div className="grid justify-items-center gap-2 rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
      <Icon className="size-8" />
      <p>{children}</p>
    </div>
  );
}
