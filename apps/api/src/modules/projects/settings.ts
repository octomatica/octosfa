// Project settings other modules need inside their own transaction (sfa_app with the project
// context): they never read the `project` table themselves.
import { eq, project, type Transaction } from "@sfa/db";

/** Photo retention of the project in months (RFC-0 «Масштаб»); `undefined` — no such project. */
export async function photoRetentionMonths(
  tx: Transaction,
  projectId: string,
): Promise<number | undefined> {
  const [row] = await tx
    .select({ months: project.photoRetentionMonths })
    .from(project)
    .where(eq(project.id, projectId));
  return row?.months;
}
