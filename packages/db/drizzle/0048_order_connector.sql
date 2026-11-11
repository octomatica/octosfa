-- Task O.8 (RFC-7 «Коннекторы», ADR-0134): the connector of the orders of a project — table
-- `order_connector` with the address of the webhook and its signing secret encrypted by the key of
-- the environment — and the schedule of the hand-over of an order (`sales_order.transfer_next_at`,
-- the function `sales_order_transfer_due` for the worker without a context). Sensitive: RLS,
-- grants, a SECURITY DEFINER function and secrets. New objects only; existing orders keep an empty
-- `transfer_next_at` (connector «Нет», nothing to send) and no data is changed. The trigger of
-- `change_seq` of orders is replaced to ignore the new column, as it ignores the other `transfer_*`.
-- Rolling back: the API of the previous release neither reads nor writes any of it; the function,
-- the table, the column (with its check and index) and the type can be dropped — the encrypted
-- secrets go with the table, receivers then need a new secret.
CREATE TYPE "public"."order_connector_kind" AS ENUM('none', 'webhook');--> statement-breakpoint
CREATE TABLE "order_connector" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" "order_connector_kind" DEFAULT 'none' NOT NULL,
	"webhook_url" text,
	"secret_key_id" text,
	"secret_nonce" "bytea",
	"secret_ciphertext" "bytea",
	"secret_prefix" text,
	"secret_created_at" timestamp with time zone,
	"updated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_connector_secret" CHECK (("order_connector"."secret_key_id" IS NULL) = ("order_connector"."secret_nonce" IS NULL)
        AND ("order_connector"."secret_key_id" IS NULL) = ("order_connector"."secret_ciphertext" IS NULL)
        AND ("order_connector"."secret_key_id" IS NULL) = ("order_connector"."secret_prefix" IS NULL)
        AND ("order_connector"."secret_key_id" IS NULL) = ("order_connector"."secret_created_at" IS NULL)),
	CONSTRAINT "order_connector_secret_box" CHECK ("order_connector"."secret_nonce" IS NULL OR (octet_length("order_connector"."secret_nonce") = 12 AND octet_length("order_connector"."secret_ciphertext") > 16)),
	CONSTRAINT "order_connector_webhook_url" CHECK ("order_connector"."webhook_url" IS NULL OR ("order_connector"."webhook_url" ~ '^https?://' AND char_length("order_connector"."webhook_url") <= 2000)),
	CONSTRAINT "order_connector_webhook" CHECK ("order_connector"."kind" <> 'webhook' OR ("order_connector"."webhook_url" IS NOT NULL AND "order_connector"."secret_key_id" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "sales_order" ADD COLUMN "transfer_next_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "order_connector" ADD CONSTRAINT "order_connector_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_connector" ADD CONSTRAINT "order_connector_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sales_order_transfer_due_idx" ON "sales_order" USING btree ("transfer_next_at") WHERE "sales_order"."transfer_next_at" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_order" ADD CONSTRAINT "sales_order_transfer_next" CHECK ("sales_order"."transfer_next_at" IS NULL OR "sales_order"."transfer_status" IN ('pending', 'failed'));--> statement-breakpoint

-- Project-level like every table with client data (ADR-0001). The `orders` module of the API
-- writes it (Platform admin and the Project admin); the worker reads it. No row is deleted by the
-- application; sfa_platform gets nothing.
ALTER TABLE "order_connector" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "order_connector" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY order_connector_app ON "order_connector" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
GRANT SELECT, INSERT ON "order_connector" TO sfa_app;--> statement-breakpoint
GRANT UPDATE ("kind", "webhook_url", "secret_key_id", "secret_nonce", "secret_ciphertext",
              "secret_prefix", "secret_created_at", "updated_by", "updated_at")
  ON "order_connector" TO sfa_app;--> statement-breakpoint

GRANT UPDATE ("transfer_next_at") ON "sales_order" TO sfa_app;--> statement-breakpoint

-- As in 0046: the hand-over to the connector does not change `change_seq`, now with its schedule.
CREATE OR REPLACE FUNCTION sfa_set_order_change_seq() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND to_jsonb(NEW) - 'change_seq' - 'updated_at' - 'transfer_status' - 'transfer_attempts'
         - 'transfer_error' - 'transferred_at' - 'transfer_next_at'
       = to_jsonb(OLD) - 'change_seq' - 'updated_at' - 'transfer_status' - 'transfer_attempts'
         - 'transfer_error' - 'transferred_at' - 'transfer_next_at'
  THEN
    NEW.change_seq := OLD.change_seq;
  ELSE
    PERFORM pg_advisory_xact_lock(hashtextextended('change_seq:' || NEW.project_id::text, 0));
    NEW.change_seq := nextval('change_seq');
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint

-- Orders the worker has to send now (ADR-0134 п. 3), earliest first: ids and the time they were
-- due, in microseconds since the epoch (the worker claims an attempt by exactly this value). Like
-- report_export_pending (0034): ids only, the worker reads the order with the context of its
-- project. EXECUTE only for sfa_app.
CREATE FUNCTION sales_order_transfer_due(max_orders integer, per_project integer)
  RETURNS TABLE (tenant_id uuid, project_id uuid, id uuid, due_us bigint)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    -- At most `per_project` earliest due orders of each project: a project with a long queue and
    -- a slow receiver does not hold back the others.
    SELECT d.tenant_id, d.project_id, d.id, d.due_us
      FROM (SELECT o.tenant_id, o.project_id, o.id, o.transfer_next_at,
                   (extract(epoch FROM o.transfer_next_at) * 1000000)::bigint AS due_us,
                   row_number() OVER (PARTITION BY o.project_id
                                      ORDER BY o.transfer_next_at, o.id) AS place
              FROM sales_order o
             WHERE o.transfer_next_at IS NOT NULL AND o.transfer_next_at <= now()) d
     WHERE d.place <= per_project
     ORDER BY d.transfer_next_at, d.id
     LIMIT max_orders
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION sales_order_transfer_due(integer, integer) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION sales_order_transfer_due(integer, integer) TO sfa_app;
