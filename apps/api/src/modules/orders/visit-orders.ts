// Orders of a visit for its card in the admin (task O.16, RFC-7 «Отчётность», spec §15 «заказ
// оформлен», ADR-0140 п. 6): the orders whose `visit_id` is the visit. The order and the visit are
// accepted in any order (scenario O-7), so this is read when the card opens, not stored.
import { and, asc, eq, salesOrder, sql, type Transaction } from "@sfa/db";

/** An order made in a visit: what its card links to. */
export interface VisitOrder {
  id: string;
  number: number;
}

/** What `visits` reads of orders, inside its transaction with the project context. */
export interface VisitOrders {
  /** Orders of the visit, by number; none — no order was made in it. */
  ofVisit(tx: Transaction, visitId: string): Promise<VisitOrder[]>;
}

export const visitOrders: VisitOrders = {
  ofVisit: (tx, visitId) =>
    tx
      .select({ id: salesOrder.id, number: salesOrder.number })
      .from(salesOrder)
      .where(
        and(
          sql`${salesOrder.projectId} = sfa_current_project_id()`,
          eq(salesOrder.visitId, visitId),
        ),
      )
      .orderBy(asc(salesOrder.number)),
};
