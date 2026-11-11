// GENERATED CODE - DO NOT MODIFY BY HAND
// Source: contracts/order-webhook.schema.json. Regenerate: pnpm --filter @sfa/config generate

/**
 * This interface was referenced by `OrderWebhook`'s JSON-Schema
 * via the `definition` "WebhookMoney".
 */
export type WebhookMoney = string;

/**
 * The body of a request of the connector «Вебхук» (RFC-7 «Коннекторы», ADR-0134 п. 5): `POST` of `application/json` to the address of the project, one accepted order per request. Headers: `X-Sfa-Signature: sha256=<hex>` — HMAC-SHA256 of the raw body bytes with the secret of the project (the whole `whsec_…` string in UTF-8 is the key); `X-Sfa-Event: order.accepted`; `X-Sfa-Order-Id` — the UUID of the order; `X-Sfa-Delivery-Attempt` — the attempt, from 1. Any 2xx answer means delivered; anything else, a timeout (30 s) or a redirect is a failure, and the order is sent again by the schedule for 24 hours, and again on «Повторить». The same order can arrive more than once: the receiver keeps `order.id` and drops a repeat. Money is a decimal string with up to 4 decimals in the currency of the order, weight a decimal string in kg; directory references carry the id, the code of the client's system (`external_code`) and the current name. Fields are only added; the receiver ignores fields it does not know.
 */
export interface OrderWebhook {
  event: "order.accepted";
  /**
   * When this attempt was made (RFC 3339, UTC): signed with the body, so the receiver may refuse old requests.
   */
  sent_at: string;
  order: WebhookOrder;
}
/**
 * This interface was referenced by `OrderWebhook`'s JSON-Schema
 * via the `definition` "WebhookOrder".
 */
export interface WebhookOrder {
  /**
   * UUID of the order, made on the phone: the key of idempotency on the receiver's side.
   */
  id: string;
  /**
   * Number of the order in the project, from 1.
   */
  number: number;
  project_id: string;
  /**
   * Status of the order on our side.
   */
  status: "accepted";
  accepted_at: string;
  created_on_device_at: string;
  /**
   * The visit the order was made in, if any.
   */
  visit_id: string | null;
  /**
   * The staff member who made the order.
   */
  user: {
    id: string;
    name: string;
  };
  outlet: WebhookRef;
  contract: WebhookRef;
  counterparty: WebhookRef1;
  warehouse: WebhookRef;
  price_list: WebhookRef2;
  /**
   * Date of delivery, YYYY-MM-DD.
   */
  delivery_date: string;
  /**
   * Way of delivery, when the project asks for it.
   */
  delivery_method: "shipment" | "pickup" | null;
  /**
   * The promotion the order takes part in.
   */
  promo: WebhookRef | null;
  /**
   * «Takes part in a promotion» without a chosen promotion.
   */
  promo_participation: boolean;
  /**
   * Discount of the order, %, 0.5–99 in steps of 0.5; empty — none.
   */
  discount_percent: string | null;
  comment: string | null;
  /**
   * ISO 4217 code.
   */
  currency: string;
  line_count: number;
  total_quantity: number;
  /**
   * Sum with VAT, counted by our server from its prices.
   */
  total_sum: string;
  total_vat: WebhookMoney;
  total_weight_kg: string;
  /**
   * The total the staff member saw on the phone, for reference.
   */
  device_total_sum: WebhookMoney | null;
  /**
   * The total of the server differs from the total of the phone.
   */
  prices_changed: boolean;
  /**
   * @minItems 1
   */
  lines: [WebhookOrderLine, ...WebhookOrderLine[]];
}
/**
 * A record of a directory of the project.
 *
 * This interface was referenced by `OrderWebhook`'s JSON-Schema
 * via the `definition` "WebhookRef".
 */
export interface WebhookRef {
  id: string;
  external_code: string;
  name: string;
}
/**
 * A record of a directory of the project.
 */
export interface WebhookRef1 {
  id: string;
  external_code: string;
  name: string;
}
/**
 * A record of a directory of the project.
 */
export interface WebhookRef2 {
  id: string;
  external_code: string;
  name: string;
}
/**
 * This interface was referenced by `OrderWebhook`'s JSON-Schema
 * via the `definition` "WebhookOrderLine".
 */
export interface WebhookOrderLine {
  /**
   * Place of the line in the order, from 0.
   */
  position: number;
  product: WebhookRef;
  quantity: number;
  price_list: WebhookRef;
  discount_percent: string | null;
  unit_price: WebhookMoney;
  discounted_unit_price: WebhookMoney;
  /**
   * Sum of the line with VAT.
   */
  sum: string;
  /**
   * VAT rate, %.
   */
  vat_rate: string;
  vat: WebhookMoney;
  weight_kg: string;
}
/**
 * This interface was referenced by `OrderWebhook`'s JSON-Schema
 * via the `definition` "OrderWebhookBody".
 */
export interface OrderWebhookBody {
  event: "order.accepted";
  /**
   * When this attempt was made (RFC 3339, UTC): signed with the body, so the receiver may refuse old requests.
   */
  sent_at: string;
  order: WebhookOrder;
}

/** The order webhook JSON Schema, verbatim. */
export const orderWebhookJsonSchema = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://sfa.octomatica.io/contracts/order-webhook.schema.json",
  "title": "OrderWebhook",
  "description": "The body of a request of the connector «Вебхук» (RFC-7 «Коннекторы», ADR-0134 п. 5): `POST` of `application/json` to the address of the project, one accepted order per request. Headers: `X-Sfa-Signature: sha256=<hex>` — HMAC-SHA256 of the raw body bytes with the secret of the project (the whole `whsec_…` string in UTF-8 is the key); `X-Sfa-Event: order.accepted`; `X-Sfa-Order-Id` — the UUID of the order; `X-Sfa-Delivery-Attempt` — the attempt, from 1. Any 2xx answer means delivered; anything else, a timeout (30 s) or a redirect is a failure, and the order is sent again by the schedule for 24 hours, and again on «Повторить». The same order can arrive more than once: the receiver keeps `order.id` and drops a repeat. Money is a decimal string with up to 4 decimals in the currency of the order, weight a decimal string in kg; directory references carry the id, the code of the client's system (`external_code`) and the current name. Fields are only added; the receiver ignores fields it does not know.",
  "$ref": "#/$defs/OrderWebhookBody",
  "$defs": {
    "OrderWebhookBody": {
      "type": "object",
      "required": [
        "event",
        "sent_at",
        "order"
      ],
      "additionalProperties": false,
      "properties": {
        "event": {
          "const": "order.accepted"
        },
        "sent_at": {
          "description": "When this attempt was made (RFC 3339, UTC): signed with the body, so the receiver may refuse old requests.",
          "type": "string",
          "format": "date-time"
        },
        "order": {
          "$ref": "#/$defs/WebhookOrder"
        }
      }
    },
    "WebhookRef": {
      "description": "A record of a directory of the project.",
      "type": "object",
      "required": [
        "id",
        "external_code",
        "name"
      ],
      "additionalProperties": false,
      "properties": {
        "id": {
          "type": "string",
          "format": "uuid"
        },
        "external_code": {
          "type": "string"
        },
        "name": {
          "type": "string"
        }
      }
    },
    "WebhookMoney": {
      "type": "string",
      "pattern": "^-?\\d+(\\.\\d{1,4})?$"
    },
    "WebhookOrder": {
      "type": "object",
      "required": [
        "id",
        "number",
        "project_id",
        "status",
        "accepted_at",
        "created_on_device_at",
        "visit_id",
        "user",
        "outlet",
        "contract",
        "counterparty",
        "warehouse",
        "price_list",
        "delivery_date",
        "delivery_method",
        "promo",
        "promo_participation",
        "discount_percent",
        "comment",
        "currency",
        "line_count",
        "total_quantity",
        "total_sum",
        "total_vat",
        "total_weight_kg",
        "device_total_sum",
        "prices_changed",
        "lines"
      ],
      "additionalProperties": false,
      "properties": {
        "id": {
          "description": "UUID of the order, made on the phone: the key of idempotency on the receiver's side.",
          "type": "string",
          "format": "uuid"
        },
        "number": {
          "description": "Number of the order in the project, from 1.",
          "type": "integer",
          "minimum": 1
        },
        "project_id": {
          "type": "string",
          "format": "uuid"
        },
        "status": {
          "description": "Status of the order on our side.",
          "const": "accepted"
        },
        "accepted_at": {
          "type": "string",
          "format": "date-time"
        },
        "created_on_device_at": {
          "type": "string",
          "format": "date-time"
        },
        "visit_id": {
          "description": "The visit the order was made in, if any.",
          "type": [
            "string",
            "null"
          ],
          "format": "uuid"
        },
        "user": {
          "description": "The staff member who made the order.",
          "type": "object",
          "required": [
            "id",
            "name"
          ],
          "additionalProperties": false,
          "properties": {
            "id": {
              "type": "string",
              "format": "uuid"
            },
            "name": {
              "type": "string"
            }
          }
        },
        "outlet": {
          "$ref": "#/$defs/WebhookRef"
        },
        "contract": {
          "$ref": "#/$defs/WebhookRef"
        },
        "counterparty": {
          "description": "The counterparty of the contract.",
          "$ref": "#/$defs/WebhookRef"
        },
        "warehouse": {
          "$ref": "#/$defs/WebhookRef"
        },
        "price_list": {
          "description": "Price list of the order; a line may have its own.",
          "$ref": "#/$defs/WebhookRef"
        },
        "delivery_date": {
          "description": "Date of delivery, YYYY-MM-DD.",
          "type": "string",
          "format": "date"
        },
        "delivery_method": {
          "description": "Way of delivery, when the project asks for it.",
          "enum": [
            "shipment",
            "pickup",
            null
          ]
        },
        "promo": {
          "description": "The promotion the order takes part in.",
          "anyOf": [
            {
              "$ref": "#/$defs/WebhookRef"
            },
            {
              "type": "null"
            }
          ]
        },
        "promo_participation": {
          "description": "«Takes part in a promotion» without a chosen promotion.",
          "type": "boolean"
        },
        "discount_percent": {
          "description": "Discount of the order, %, 0.5–99 in steps of 0.5; empty — none.",
          "type": [
            "string",
            "null"
          ]
        },
        "comment": {
          "type": [
            "string",
            "null"
          ]
        },
        "currency": {
          "description": "ISO 4217 code.",
          "type": "string",
          "pattern": "^[A-Z]{3}$"
        },
        "line_count": {
          "type": "integer",
          "minimum": 1
        },
        "total_quantity": {
          "type": "integer",
          "minimum": 1
        },
        "total_sum": {
          "description": "Sum with VAT, counted by our server from its prices.",
          "$ref": "#/$defs/WebhookMoney"
        },
        "total_vat": {
          "$ref": "#/$defs/WebhookMoney"
        },
        "total_weight_kg": {
          "type": "string"
        },
        "device_total_sum": {
          "description": "The total the staff member saw on the phone, for reference.",
          "anyOf": [
            {
              "$ref": "#/$defs/WebhookMoney"
            },
            {
              "type": "null"
            }
          ]
        },
        "prices_changed": {
          "description": "The total of the server differs from the total of the phone.",
          "type": "boolean"
        },
        "lines": {
          "type": "array",
          "minItems": 1,
          "items": {
            "$ref": "#/$defs/WebhookOrderLine"
          }
        }
      }
    },
    "WebhookOrderLine": {
      "type": "object",
      "required": [
        "position",
        "product",
        "quantity",
        "price_list",
        "discount_percent",
        "unit_price",
        "discounted_unit_price",
        "sum",
        "vat_rate",
        "vat",
        "weight_kg"
      ],
      "additionalProperties": false,
      "properties": {
        "position": {
          "description": "Place of the line in the order, from 0.",
          "type": "integer",
          "minimum": 0
        },
        "product": {
          "$ref": "#/$defs/WebhookRef"
        },
        "quantity": {
          "type": "integer",
          "minimum": 1
        },
        "price_list": {
          "$ref": "#/$defs/WebhookRef"
        },
        "discount_percent": {
          "type": [
            "string",
            "null"
          ]
        },
        "unit_price": {
          "$ref": "#/$defs/WebhookMoney"
        },
        "discounted_unit_price": {
          "$ref": "#/$defs/WebhookMoney"
        },
        "sum": {
          "description": "Sum of the line with VAT.",
          "$ref": "#/$defs/WebhookMoney"
        },
        "vat_rate": {
          "description": "VAT rate, %.",
          "type": "string"
        },
        "vat": {
          "$ref": "#/$defs/WebhookMoney"
        },
        "weight_kg": {
          "type": "string"
        }
      }
    }
  }
};
