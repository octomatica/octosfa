import { Link, useParams } from "@tanstack/react-router";
import { RetryIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { type OrderCard, useOrder, useRetryTransfer } from "@/features/orders/queries";
import { useProjects } from "@/features/queries";
import { t, useT } from "@/i18n";
import { ApiError, errorText } from "@/lib/errors";
import { moneyText, numberText, transferText } from "@/lib/orders";
import { localDateTime } from "@/lib/visit-format";
import { LoadState, PageTitle } from "./app-layout";

/** A row of the card's facts; `warn` — a value the admin should look at. */
type Fact = [term: string, value: string, warn?: boolean];

const ref = (r: { external_code: string; name: string } | null) =>
  r ? [r.external_code, r.name].filter(Boolean).join(" · ") : "—";

const percent = (v: string | null) => (v === null ? "—" : `${numberText(v)} %`);

/** Facts of the header (RFC-7, O-6): who, where, when, by what contract and price list. */
export function orderFacts(order: OrderCard, timezone: string): Fact[] {
  const o = t().orders;
  const at = (iso: string) => localDateTime(iso, timezone);
  return [
    [o.outlet, ref(order.outlet)],
    [o.employee, order.author.name],
    [o.accepted_, at(order.accepted_at)],
    [o.createdOnDevice, at(order.created_on_device_at)],
    [o.deliveryDate, order.delivery_date],
    [o.contract, ref(order.contract)],
    [o.counterparty, ref(order.counterparty)],
    [o.warehouse, ref(order.warehouse)],
    [o.priceList, ref(order.price_list)],
    ...(order.delivery_method
      ? ([[o.deliveryMethod, o.methods[order.delivery_method]]] as Fact[])
      : []),
    ...(order.promo
      ? ([
          [o.promo, ref(order.promo)],
          [o.promoParticipation, order.promo_participation ? o.yes : o.no],
        ] as Fact[])
      : []),
    ...(order.discount_percent !== null
      ? ([[o.discount, percent(order.discount_percent)]] as Fact[])
      : []),
    ...(order.comment ? ([[o.comment, order.comment]] as Fact[]) : []),
  ];
}

/** Totals of the order: the server sums, and what the phone showed when prices changed (O-6). */
export function orderTotals(order: OrderCard): Fact[] {
  const o = t().orders;
  const money = (v: string) => moneyText(v, order.currency);
  return [
    [o.serverTotal, money(order.total_sum), order.prices_changed],
    ...(order.device_total_sum !== null
      ? ([[o.deviceTotal, money(order.device_total_sum), order.prices_changed]] as Fact[])
      : []),
    [o.vat, money(order.total_vat)],
    [o.quantity, String(order.total_quantity)],
    [o.weight, o.kg(numberText(order.total_weight_kg))],
  ];
}

/** Facts of the transfer to the accounting system (ADR-0134): status, attempts, last error. */
export function transferFacts(order: OrderCard, timezone: string): Fact[] {
  const o = t().orders;
  const tr = order.transfer;
  const at = (iso: string | null) => (iso ? localDateTime(iso, timezone) : "—");
  return [
    [o.status, transferText(tr), tr.status === "failed"],
    [o.attempts, String(tr.attempts)],
    ...(tr.error ? ([[o.lastError, tr.error, true]] as Fact[]) : []),
    ...(tr.transferred_at ? ([[o.transferredAt, at(tr.transferred_at)]] as Fact[]) : []),
    ...(tr.next_at ? ([[o.nextAttempt, at(tr.next_at)]] as Fact[]) : []),
  ];
}

function Facts({ label, facts }: { label: string; facts: Fact[] }) {
  return (
    <dl aria-label={label} className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
      {facts.map(([term, value, warn]) => (
        <div key={term} className="contents">
          <dt className="text-muted-foreground">{term}</dt>
          <dd className={warn ? "text-warning" : undefined}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const TH = "py-2 pr-4 font-medium";
const TD = "py-2 pr-4";

/**
 * The card of an order (task O.10, RFC-7 «Админка», O-6): the header, the lines as sent with the
 * server prices, the final lines from the accounting system, the sums with «Prices changed» and the
 * transfer with «Retry transfer» for the roles the API allows (`can_retry`).
 */
export function OrderPage() {
  const { projectId, orderId } = useParams({ from: "/app/projects/$projectId/orders/$orderId" });
  const order = useOrder(projectId, orderId);
  const project = useProjects([projectId])[0]?.data;
  const notFound = order.error instanceof ApiError && order.error.status === 404;
  const o = useT().orders;
  return (
    <>
      <Link
        to="/projects/$projectId/orders"
        params={{ projectId }}
        className="text-sm text-muted-foreground hover:underline"
      >
        {o.backToOrders}
      </Link>
      {notFound ? (
        <p role="alert" className="text-sm text-destructive">
          {o.notFound}
        </p>
      ) : (
        <LoadState isPending={order.isPending} error={order.error} />
      )}
      {order.data && (
        <OrderView projectId={projectId} order={order.data} timezone={project?.timezone ?? "UTC"} />
      )}
    </>
  );
}

function OrderView({
  projectId,
  order,
  timezone,
}: {
  projectId: string;
  order: OrderCard;
  timezone: string;
}) {
  const texts = useT();
  const o = texts.orders;
  const money = (v: string) => moneyText(v, order.currency);
  return (
    <>
      <PageTitle>{o.cardTitle(order.number, ref(order.outlet))}</PageTitle>
      <p className="text-xs text-muted-foreground">{o.projectTimes(timezone)}</p>
      {order.prices_changed && (
        <p role="status" className="text-sm text-warning">
          {o.pricesChanged}
          {order.device_total_sum !== null &&
            `: ${o.pricesChangedHint(money(order.device_total_sum))}`}
        </p>
      )}
      <Card>
        <CardContent>
          <Facts label={o.details} facts={orderFacts(order, timezone)} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{o.linesTitle}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table aria-label={o.linesTitle} className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                <th scope="col" className={TH}>
                  {o.sku}
                </th>
                <th scope="col" className={TH}>
                  {o.quantity}
                </th>
                <th scope="col" className={TH}>
                  {o.priceList}
                </th>
                <th scope="col" className={TH}>
                  {o.price}
                </th>
                <th scope="col" className={TH}>
                  {o.lineDiscount}
                </th>
                <th scope="col" className={TH}>
                  {o.discountedPrice}
                </th>
                <th scope="col" className={TH}>
                  {o.sum}
                </th>
                <th scope="col" className={TH}>
                  {o.vatRate}
                </th>
                <th scope="col" className={TH}>
                  {o.vat}
                </th>
                <th scope="col" className={TH}>
                  {o.weight}
                </th>
              </tr>
            </thead>
            <tbody>
              {order.lines.map((l) => (
                <tr key={l.position} className="border-b align-top last:border-0">
                  <th scope="row" className={`${TD} text-left font-normal`}>
                    {ref(l.product)}
                  </th>
                  <td className={TD}>{l.quantity}</td>
                  <td className={TD}>{ref(l.price_list)}</td>
                  <td className={TD}>{money(l.unit_price)}</td>
                  <td className={TD}>{percent(l.discount_percent)}</td>
                  <td className={TD}>{money(l.discounted_unit_price)}</td>
                  <td className={TD}>{money(l.line_sum)}</td>
                  <td className={TD}>{percent(l.vat_rate)}</td>
                  <td className={TD}>{money(l.vat)}</td>
                  <td className={TD}>{o.kg(numberText(l.weight_kg))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{o.totals}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Facts label={o.totals} facts={orderTotals(order)} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{o.finalLinesTitle}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 overflow-x-auto">
          {order.final_lines.length === 0 ? (
            <p className="text-sm text-muted-foreground">{o.finalLinesNone}</p>
          ) : (
            <>
              {order.final_lines_at && (
                <p className="text-xs text-muted-foreground">
                  {o.finalLinesAt(localDateTime(order.final_lines_at, timezone))}
                </p>
              )}
              <table aria-label={o.finalLinesTitle} className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left">
                    <th scope="col" className={TH}>
                      {o.sku}
                    </th>
                    <th scope="col" className={TH}>
                      {o.quantity}
                    </th>
                    <th scope="col" className={TH}>
                      {o.price}
                    </th>
                    <th scope="col" className={TH}>
                      {o.lineDiscount}
                    </th>
                    <th scope="col" className={TH}>
                      {o.sum}
                    </th>
                    <th scope="col" className={TH}>
                      {o.vat}
                    </th>
                    <th scope="col" className={TH}>
                      {o.weight}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {order.final_lines.map((l) => (
                    <tr key={l.position} className="border-b align-top last:border-0">
                      <th scope="row" className={`${TD} text-left font-normal`}>
                        {ref(l.product)}
                      </th>
                      <td className={TD}>{l.quantity}</td>
                      <td className={TD}>{money(l.unit_price)}</td>
                      <td className={TD}>{percent(l.discount_percent)}</td>
                      <td className={TD}>{money(l.line_sum)}</td>
                      <td className={TD}>{money(l.vat)}</td>
                      <td className={TD}>{o.kg(numberText(l.weight_kg))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </CardContent>
      </Card>

      <Transfer projectId={projectId} order={order} timezone={timezone} />
    </>
  );
}

function Transfer({
  projectId,
  order,
  timezone,
}: {
  projectId: string;
  order: OrderCard;
  timezone: string;
}) {
  const texts = useT();
  const o = texts.orders;
  const retry = useRetryTransfer(projectId, order.id);
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{o.transferTitle}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        {order.transfer.status === null && !order.can_retry ? (
          <p className="text-sm text-muted-foreground">{o.transferNone}</p>
        ) : (
          <Facts label={o.transferTitle} facts={transferFacts(order, timezone)} />
        )}
        {order.can_retry && (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              size="sm"
              variant="outline"
              disabled={retry.isPending}
              onClick={() => retry.mutate()}
            >
              <RetryIcon className="size-4" />
              {retry.isPending ? o.retrying : o.retry}
            </Button>
            {retry.isSuccess && (
              <span role="status" className="text-sm">
                {o.retried}
              </span>
            )}
            {retry.error && (
              <span role="alert" className="text-sm text-destructive">
                {texts.common.couldNotSave(errorText(retry.error))}
              </span>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
