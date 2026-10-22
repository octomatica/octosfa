// Stream `last_prices` of the mobile pull (ADR-0068): rows of the mart `rpt.last_price`, which the
// worker writes, read inside the pull's snapshot transaction with the project context.
import { and, asc, gt, inArray, lastPrice, sql, type Transaction } from "@sfa/db";

/** A last price of stream `last_prices` with its `change_seq`. */
export interface SyncLastPriceRow {
  outletId: string;
  productId: string;
  questionKey: string;
  /** Decimal as stored, e.g. `4.99`. */
  value: string;
  /** Day of the visit `YYYY-MM-DD` in the outlet's time zone. */
  visitDate: string;
  active: boolean;
  changeSeq: number;
}

/**
 * Up to `limit` last prices of `outletIds` with `change_seq` above `afterSeq`, in `change_seq`
 * order, removed ones included; only of visits from `from` on (ADR-0068 п. 3). A price leaves the
 * window by its date alone, so a skipped row never had to reach the device: one it already has is
 * older than the window and hidden there, and a change of a row gives it a new number and date.
 */
export async function lastPricePage(
  tx: Transaction,
  outletIds: readonly string[],
  from: string,
  afterSeq: number,
  limit: number,
): Promise<SyncLastPriceRow[]> {
  if (outletIds.length === 0) return [];
  return tx
    .select({
      outletId: lastPrice.outletId,
      productId: lastPrice.productId,
      questionKey: lastPrice.questionKey,
      value: lastPrice.value,
      visitDate: lastPrice.visitDate,
      active: lastPrice.active,
      changeSeq: lastPrice.changeSeq,
    })
    .from(lastPrice)
    .where(
      and(
        sql`${lastPrice.projectId} = sfa_current_project_id()`,
        inArray(lastPrice.outletId, [...outletIds]),
        gt(lastPrice.changeSeq, afterSeq),
        sql`${lastPrice.visitDate} >= ${from}::date`,
      ),
    )
    .orderBy(asc(lastPrice.changeSeq))
    .limit(limit);
}
