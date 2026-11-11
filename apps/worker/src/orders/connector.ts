// The interface of a connector of orders (task O.8, RFC-7 «Коннекторы», ADR-0134 п. 4): the code in
// the worker that hands accepted orders to the accounting system of the client. RFC-7 names three
// abilities: send an order, get its status and final lines, load directories. The two generic
// connectors of the first version — «Нет» and «Вебхук» — only send (and «Нет» not even that); a
// connector to the system of a particular client is a new file behind the same interface, chosen
// in the settings of the project (`order_connector.kind`), deployed with the server.
import type { OrderWebhook } from "@sfa/config";

/** `order_connector.kind`; no row — `none`. */
export type ConnectorKind = "none" | "webhook";

/** One accepted order to send: the body of the contract and the number of this attempt. */
export interface OutgoingOrder {
  body: OrderWebhook;
  /** From 1; a receiver may see the same order again (a retry, «Повторить»). */
  attempt: number;
}

export type SendOutcome =
  | { ok: true }
  /** Not delivered. `error` is shown in the admin as is: no secrets, at most 500 characters. */
  | { ok: false; error: string };

/** What a connector of a client's system may return for an order (not used yet, RFC-7). */
export interface OrderStatusUpdate {
  status: string;
  finalLines: { productCode: string; quantity: number; unitPrice: string; sum: string }[];
}

export interface OrderConnector {
  readonly kind: ConnectorKind;
  /** Hands the order over; a refusal of the receiver is an outcome, not an exception. */
  send(order: OutgoingOrder): Promise<SendOutcome>;
  /** Status and final lines of an order from the client's system; generic connectors have none. */
  fetchStatus?(orderId: string): Promise<OrderStatusUpdate | undefined>;
  /**
   * Directories from the client's system, as the batches of `/api/connector/v1` (ADR-0133 п. 4);
   * generic connectors have none (the client pushes them with the API key).
   */
  loadDirectories?(): Promise<{ directory: string; rows: Record<string, unknown>[] }[]>;
}

/** Connector «Нет» (the default): orders stay in the admin and its Excel; nothing is sent. */
export const noneConnector: OrderConnector = {
  kind: "none",
  async send() {
    return { ok: false, error: "The connector of the project is «None»: orders are not sent" };
  },
};
