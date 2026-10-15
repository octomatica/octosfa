/**
 * Transaction context for RLS (ADR-0001). Values are applied with `set_config(name, value, true)`,
 * the parameterised form of `SET LOCAL`: they disappear when the transaction ends, so a pooled
 * connection never carries one request's tenant into the next.
 */
export interface SessionContext {
  tenantId?: string;
  /** Requires `tenantId`. */
  projectId?: string;
  userId?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Settings to apply, in a fixed order. Absent values are '' — the same as "no context". */
export function contextSettings(ctx: SessionContext): [name: string, value: string][] {
  if (ctx.projectId !== undefined && ctx.tenantId === undefined) {
    throw new Error("session context: projectId requires tenantId");
  }
  const entries: [string, string | undefined][] = [
    ["app.tenant_id", ctx.tenantId],
    ["app.project_id", ctx.projectId],
    ["app.user_id", ctx.userId],
  ];
  return entries.map(([name, value]) => {
    if (value !== undefined && !UUID.test(value)) {
      throw new Error(`session context: ${name} is not a UUID`);
    }
    return [name, value ?? ""];
  });
}
