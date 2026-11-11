-- Task O.2 (RFC-7 «Данные» и «Настройки проекта», ADR-0128): tables of field orders. Directories
-- (SKU groups and their links, price lists and prices, warehouses and stock, counterparties,
-- contracts of outlets with their individual prices, promos and their outlets, days off of
-- outlets), accepted orders with their lines and final lines, the «Заказы» settings and the order
-- counter of the project, weight and VAT rate of a SKU, the public name of an outlet and the flag
-- «Может создавать заказы» of a membership. Sensitive: new RLS policies and grants. New tables and
-- new columns with defaults only: no existing data is changed. Rolling back is dropping the new
-- tables, types and columns; the API of the previous release reads none of them.
CREATE TYPE "public"."order_delivery_method" AS ENUM('shipment', 'pickup');--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('accepted');--> statement-breakpoint
CREATE TYPE "public"."order_transfer_status" AS ENUM('pending', 'sent', 'failed');--> statement-breakpoint
CREATE TABLE "contract" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"external_code" text NOT NULL,
	"name" text NOT NULL,
	"outlet_id" uuid NOT NULL,
	"counterparty_id" uuid NOT NULL,
	"price_list_id" uuid NOT NULL,
	"warehouse_id" uuid,
	"active" boolean DEFAULT true NOT NULL,
	"change_seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contract_project_external_code_unique" UNIQUE("project_id","external_code"),
	CONSTRAINT "contract_tenant_project_id_unique" UNIQUE("tenant_id","project_id","id"),
	CONSTRAINT "contract_tenant_project_outlet_id_unique" UNIQUE("tenant_id","project_id","outlet_id","id")
);
--> statement-breakpoint
CREATE TABLE "contract_price_rule" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"contract_id" uuid NOT NULL,
	"product_id" uuid,
	"group_id" uuid,
	"price_list_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"change_seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contract_price_rule_product_or_group" CHECK (("contract_price_rule"."product_id" IS NULL) <> ("contract_price_rule"."group_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "counterparty" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"external_code" text NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"change_seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "counterparty_project_external_code_unique" UNIQUE("project_id","external_code"),
	CONSTRAINT "counterparty_tenant_project_id_unique" UNIQUE("tenant_id","project_id","id")
);
--> statement-breakpoint
CREATE TABLE "outlet_closed_day" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"outlet_id" uuid NOT NULL,
	"day" date NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"change_seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outlet_closed_day_outlet_day_unique" UNIQUE("outlet_id","day")
);
--> statement-breakpoint
CREATE TABLE "price_list" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"external_code" text NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"change_seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "price_list_project_external_code_unique" UNIQUE("project_id","external_code"),
	CONSTRAINT "price_list_tenant_project_id_unique" UNIQUE("tenant_id","project_id","id")
);
--> statement-breakpoint
CREATE TABLE "product_group" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"external_code" text NOT NULL,
	"name" text NOT NULL,
	"parent_id" uuid,
	"sort_index" integer,
	"active" boolean DEFAULT true NOT NULL,
	"change_seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_group_project_external_code_unique" UNIQUE("project_id","external_code"),
	CONSTRAINT "product_group_tenant_project_id_unique" UNIQUE("tenant_id","project_id","id"),
	CONSTRAINT "product_group_parent_not_self" CHECK ("product_group"."parent_id" <> "product_group"."id")
);
--> statement-breakpoint
CREATE TABLE "product_group_member" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"change_seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_group_member_group_product_unique" UNIQUE("group_id","product_id")
);
--> statement-breakpoint
CREATE TABLE "product_price" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"price_list_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"price" numeric(18, 4) NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"change_seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_price_price_list_product_unique" UNIQUE("price_list_id","product_id"),
	CONSTRAINT "product_price_not_negative" CHECK ("product_price"."price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "promo" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"external_code" text NOT NULL,
	"name" text NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"change_seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "promo_project_external_code_unique" UNIQUE("project_id","external_code"),
	CONSTRAINT "promo_tenant_project_id_unique" UNIQUE("tenant_id","project_id","id"),
	CONSTRAINT "promo_dates" CHECK ("promo"."ends_on" >= "promo"."starts_on")
);
--> statement-breakpoint
CREATE TABLE "promo_outlet" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"promo_id" uuid NOT NULL,
	"outlet_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"change_seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "promo_outlet_promo_outlet_unique" UNIQUE("promo_id","outlet_id")
);
--> statement-breakpoint
CREATE TABLE "sales_order" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"user_id" uuid NOT NULL,
	"outlet_id" uuid NOT NULL,
	"visit_id" uuid,
	"contract_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"price_list_id" uuid NOT NULL,
	"delivery_date" date NOT NULL,
	"delivery_method" "order_delivery_method",
	"promo_id" uuid,
	"promo_participation" boolean DEFAULT false NOT NULL,
	"discount_percent" numeric(3, 1),
	"comment" text,
	"currency" text NOT NULL,
	"line_count" integer NOT NULL,
	"total_quantity" integer NOT NULL,
	"total_sum" numeric(18, 4) NOT NULL,
	"total_vat" numeric(18, 4) NOT NULL,
	"total_weight_kg" numeric(12, 3) NOT NULL,
	"device_total_sum" numeric(18, 4),
	"prices_changed" boolean DEFAULT false NOT NULL,
	"content_hash" text NOT NULL,
	"created_on_device_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" "order_status" DEFAULT 'accepted' NOT NULL,
	"transfer_status" "order_transfer_status",
	"transfer_attempts" integer DEFAULT 0 NOT NULL,
	"transfer_error" text,
	"transferred_at" timestamp with time zone,
	"final_lines_at" timestamp with time zone,
	"change_seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_order_project_number_unique" UNIQUE("project_id","number"),
	CONSTRAINT "sales_order_tenant_project_id_unique" UNIQUE("tenant_id","project_id","id"),
	CONSTRAINT "sales_order_number_positive" CHECK ("sales_order"."number" > 0),
	CONSTRAINT "sales_order_promo" CHECK ("sales_order"."promo_id" IS NULL OR NOT "sales_order"."promo_participation"),
	CONSTRAINT "sales_order_discount" CHECK ("sales_order"."discount_percent" IS NULL OR ("sales_order"."discount_percent" BETWEEN 0.5 AND 99 AND "sales_order"."discount_percent" * 2 = trunc("sales_order"."discount_percent" * 2))),
	CONSTRAINT "sales_order_comment" CHECK ("sales_order"."comment" IS NULL OR (btrim("sales_order"."comment") <> '' AND length("sales_order"."comment") <= 1000)),
	CONSTRAINT "sales_order_currency" CHECK ("sales_order"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "sales_order_totals" CHECK ("sales_order"."line_count" > 0 AND "sales_order"."total_quantity" > 0 AND "sales_order"."total_sum" >= 0 AND "sales_order"."total_vat" >= 0 AND "sales_order"."total_weight_kg" >= 0),
	CONSTRAINT "sales_order_transfer_attempts" CHECK ("sales_order"."transfer_attempts" >= 0),
	CONSTRAINT "sales_order_transfer_error" CHECK ("sales_order"."transfer_error" IS NULL OR "sales_order"."transfer_status" = 'failed'),
	CONSTRAINT "sales_order_transferred" CHECK ("sales_order"."transfer_status" IS DISTINCT FROM 'sent' OR "sales_order"."transferred_at" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "sales_order_final_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"discount_percent" numeric(3, 1),
	"unit_price" numeric(18, 4) NOT NULL,
	"line_sum" numeric(18, 4) NOT NULL,
	"vat" numeric(18, 4) NOT NULL,
	"weight_kg" numeric(12, 3) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_order_final_line_order_position_unique" UNIQUE("order_id","position"),
	CONSTRAINT "sales_order_final_line_position" CHECK ("sales_order_final_line"."position" >= 0),
	CONSTRAINT "sales_order_final_line_quantity" CHECK ("sales_order_final_line"."quantity" >= 0),
	CONSTRAINT "sales_order_final_line_discount" CHECK ("sales_order_final_line"."discount_percent" IS NULL OR ("sales_order_final_line"."discount_percent" BETWEEN 0.5 AND 99 AND "sales_order_final_line"."discount_percent" * 2 = trunc("sales_order_final_line"."discount_percent" * 2))),
	CONSTRAINT "sales_order_final_line_amounts" CHECK ("sales_order_final_line"."unit_price" >= 0 AND "sales_order_final_line"."line_sum" >= 0 AND "sales_order_final_line"."vat" >= 0 AND "sales_order_final_line"."weight_kg" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sales_order_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"price_list_id" uuid NOT NULL,
	"discount_percent" numeric(3, 1),
	"unit_price" numeric(18, 4) NOT NULL,
	"discounted_unit_price" numeric(18, 4) NOT NULL,
	"line_sum" numeric(18, 4) NOT NULL,
	"vat_rate" numeric(5, 2) NOT NULL,
	"vat" numeric(18, 4) NOT NULL,
	"weight_kg" numeric(12, 3) NOT NULL,
	CONSTRAINT "sales_order_line_order_product_unique" UNIQUE("order_id","product_id"),
	CONSTRAINT "sales_order_line_order_position_unique" UNIQUE("order_id","position"),
	CONSTRAINT "sales_order_line_position" CHECK ("sales_order_line"."position" >= 0),
	CONSTRAINT "sales_order_line_quantity" CHECK ("sales_order_line"."quantity" > 0),
	CONSTRAINT "sales_order_line_discount" CHECK ("sales_order_line"."discount_percent" IS NULL OR ("sales_order_line"."discount_percent" BETWEEN 0.5 AND 99 AND "sales_order_line"."discount_percent" * 2 = trunc("sales_order_line"."discount_percent" * 2))),
	CONSTRAINT "sales_order_line_vat_rate" CHECK ("sales_order_line"."vat_rate" >= 0 AND "sales_order_line"."vat_rate" < 100),
	CONSTRAINT "sales_order_line_amounts" CHECK ("sales_order_line"."unit_price" >= 0 AND "sales_order_line"."discounted_unit_price" >= 0 AND "sales_order_line"."line_sum" >= 0 AND "sales_order_line"."vat" >= 0 AND "sales_order_line"."weight_kg" >= 0)
);
--> statement-breakpoint
CREATE TABLE "stock" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"change_seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_warehouse_product_unique" UNIQUE("warehouse_id","product_id"),
	CONSTRAINT "stock_quantity_not_negative" CHECK ("stock"."quantity" >= 0)
);
--> statement-breakpoint
CREATE TABLE "warehouse" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"external_code" text NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"change_seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "warehouse_project_external_code_unique" UNIQUE("project_id","external_code"),
	CONSTRAINT "warehouse_tenant_project_id_unique" UNIQUE("tenant_id","project_id","id")
);
--> statement-breakpoint
ALTER TABLE "outlet" ADD COLUMN "public_name" text;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "weight_kg" numeric(12, 3) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "vat_rate" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "orders_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "order_allow_price_list_edit" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "order_allow_warehouse_edit" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "order_discount_edit" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "order_delivery_type_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "order_promo_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "order_vat_rate" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "order_last_number" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "project_membership" ADD COLUMN "can_order" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "contract" ADD CONSTRAINT "contract_outlet_fk" FOREIGN KEY ("tenant_id","project_id","outlet_id") REFERENCES "public"."outlet"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract" ADD CONSTRAINT "contract_counterparty_fk" FOREIGN KEY ("tenant_id","project_id","counterparty_id") REFERENCES "public"."counterparty"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract" ADD CONSTRAINT "contract_price_list_fk" FOREIGN KEY ("tenant_id","project_id","price_list_id") REFERENCES "public"."price_list"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract" ADD CONSTRAINT "contract_warehouse_fk" FOREIGN KEY ("tenant_id","project_id","warehouse_id") REFERENCES "public"."warehouse"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_price_rule" ADD CONSTRAINT "contract_price_rule_contract_fk" FOREIGN KEY ("tenant_id","project_id","contract_id") REFERENCES "public"."contract"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_price_rule" ADD CONSTRAINT "contract_price_rule_product_fk" FOREIGN KEY ("tenant_id","project_id","product_id") REFERENCES "public"."product"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_price_rule" ADD CONSTRAINT "contract_price_rule_group_fk" FOREIGN KEY ("tenant_id","project_id","group_id") REFERENCES "public"."product_group"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_price_rule" ADD CONSTRAINT "contract_price_rule_price_list_fk" FOREIGN KEY ("tenant_id","project_id","price_list_id") REFERENCES "public"."price_list"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "counterparty" ADD CONSTRAINT "counterparty_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_closed_day" ADD CONSTRAINT "outlet_closed_day_outlet_fk" FOREIGN KEY ("tenant_id","project_id","outlet_id") REFERENCES "public"."outlet"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_list" ADD CONSTRAINT "price_list_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_group" ADD CONSTRAINT "product_group_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_group_member" ADD CONSTRAINT "product_group_member_group_fk" FOREIGN KEY ("tenant_id","project_id","group_id") REFERENCES "public"."product_group"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_group_member" ADD CONSTRAINT "product_group_member_product_fk" FOREIGN KEY ("tenant_id","project_id","product_id") REFERENCES "public"."product"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_price" ADD CONSTRAINT "product_price_price_list_fk" FOREIGN KEY ("tenant_id","project_id","price_list_id") REFERENCES "public"."price_list"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_price" ADD CONSTRAINT "product_price_product_fk" FOREIGN KEY ("tenant_id","project_id","product_id") REFERENCES "public"."product"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promo" ADD CONSTRAINT "promo_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promo_outlet" ADD CONSTRAINT "promo_outlet_promo_fk" FOREIGN KEY ("tenant_id","project_id","promo_id") REFERENCES "public"."promo"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promo_outlet" ADD CONSTRAINT "promo_outlet_outlet_fk" FOREIGN KEY ("tenant_id","project_id","outlet_id") REFERENCES "public"."outlet"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order" ADD CONSTRAINT "sales_order_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order" ADD CONSTRAINT "sales_order_outlet_fk" FOREIGN KEY ("tenant_id","project_id","outlet_id") REFERENCES "public"."outlet"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order" ADD CONSTRAINT "sales_order_contract_fk" FOREIGN KEY ("tenant_id","project_id","outlet_id","contract_id") REFERENCES "public"."contract"("tenant_id","project_id","outlet_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order" ADD CONSTRAINT "sales_order_warehouse_fk" FOREIGN KEY ("tenant_id","project_id","warehouse_id") REFERENCES "public"."warehouse"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order" ADD CONSTRAINT "sales_order_price_list_fk" FOREIGN KEY ("tenant_id","project_id","price_list_id") REFERENCES "public"."price_list"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order" ADD CONSTRAINT "sales_order_promo_fk" FOREIGN KEY ("tenant_id","project_id","promo_id") REFERENCES "public"."promo"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_final_line" ADD CONSTRAINT "sales_order_final_line_order_fk" FOREIGN KEY ("tenant_id","project_id","order_id") REFERENCES "public"."sales_order"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_final_line" ADD CONSTRAINT "sales_order_final_line_product_fk" FOREIGN KEY ("tenant_id","project_id","product_id") REFERENCES "public"."product"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_line" ADD CONSTRAINT "sales_order_line_order_fk" FOREIGN KEY ("tenant_id","project_id","order_id") REFERENCES "public"."sales_order"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_line" ADD CONSTRAINT "sales_order_line_product_fk" FOREIGN KEY ("tenant_id","project_id","product_id") REFERENCES "public"."product"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_line" ADD CONSTRAINT "sales_order_line_price_list_fk" FOREIGN KEY ("tenant_id","project_id","price_list_id") REFERENCES "public"."price_list"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock" ADD CONSTRAINT "stock_warehouse_fk" FOREIGN KEY ("tenant_id","project_id","warehouse_id") REFERENCES "public"."warehouse"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock" ADD CONSTRAINT "stock_product_fk" FOREIGN KEY ("tenant_id","project_id","product_id") REFERENCES "public"."product"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warehouse" ADD CONSTRAINT "warehouse_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contract_outlet_idx" ON "contract" USING btree ("outlet_id");--> statement-breakpoint
CREATE INDEX "contract_project_change_seq_idx" ON "contract" USING btree ("project_id","change_seq");--> statement-breakpoint
CREATE UNIQUE INDEX "contract_price_rule_product_unique" ON "contract_price_rule" USING btree ("contract_id","product_id") WHERE "contract_price_rule"."product_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "contract_price_rule_group_unique" ON "contract_price_rule" USING btree ("contract_id","group_id") WHERE "contract_price_rule"."group_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "contract_price_rule_project_change_seq_idx" ON "contract_price_rule" USING btree ("project_id","change_seq");--> statement-breakpoint
CREATE INDEX "counterparty_project_change_seq_idx" ON "counterparty" USING btree ("project_id","change_seq");--> statement-breakpoint
CREATE INDEX "outlet_closed_day_project_change_seq_idx" ON "outlet_closed_day" USING btree ("project_id","change_seq");--> statement-breakpoint
CREATE INDEX "price_list_project_change_seq_idx" ON "price_list" USING btree ("project_id","change_seq");--> statement-breakpoint
CREATE INDEX "product_group_parent_idx" ON "product_group" USING btree ("tenant_id","project_id","parent_id") WHERE "product_group"."parent_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "product_group_project_change_seq_idx" ON "product_group" USING btree ("project_id","change_seq");--> statement-breakpoint
CREATE INDEX "product_group_member_product_idx" ON "product_group_member" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "product_group_member_project_change_seq_idx" ON "product_group_member" USING btree ("project_id","change_seq");--> statement-breakpoint
CREATE INDEX "product_price_project_change_seq_idx" ON "product_price" USING btree ("project_id","change_seq");--> statement-breakpoint
CREATE INDEX "promo_project_change_seq_idx" ON "promo" USING btree ("project_id","change_seq");--> statement-breakpoint
CREATE INDEX "promo_outlet_outlet_idx" ON "promo_outlet" USING btree ("outlet_id");--> statement-breakpoint
CREATE INDEX "promo_outlet_project_change_seq_idx" ON "promo_outlet" USING btree ("project_id","change_seq");--> statement-breakpoint
CREATE INDEX "sales_order_user_idx" ON "sales_order" USING btree ("project_id","user_id","accepted_at");--> statement-breakpoint
CREATE INDEX "sales_order_accepted_idx" ON "sales_order" USING btree ("project_id","accepted_at");--> statement-breakpoint
CREATE INDEX "sales_order_outlet_idx" ON "sales_order" USING btree ("project_id","outlet_id");--> statement-breakpoint
CREATE INDEX "sales_order_visit_idx" ON "sales_order" USING btree ("project_id","visit_id") WHERE "sales_order"."visit_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "sales_order_project_change_seq_idx" ON "sales_order" USING btree ("project_id","change_seq");--> statement-breakpoint
CREATE INDEX "stock_project_change_seq_idx" ON "stock" USING btree ("project_id","change_seq");--> statement-breakpoint
CREATE INDEX "warehouse_project_change_seq_idx" ON "warehouse" USING btree ("project_id","change_seq");--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_weight_kg" CHECK ("product"."weight_kg" >= 0);--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_vat_rate_range" CHECK ("product"."vat_rate" IS NULL OR ("product"."vat_rate" >= 0 AND "product"."vat_rate" < 100));--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_order_vat_rate_range" CHECK ("project"."order_vat_rate" IS NULL OR ("project"."order_vat_rate" >= 0 AND "project"."order_vat_rate" < 100));--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_orders_vat_rate" CHECK (NOT "project"."orders_enabled" OR "project"."order_vat_rate" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_order_last_number" CHECK ("project"."order_last_number" >= 0);--> statement-breakpoint

-- The parent of a group is a group of the same project. SET NULL of the parent column only
-- (PostgreSQL 15+), like `chat_message_reply_fk`: the erasure of a project deletes groups in
-- batches (ADR-0091) and a batch may take a parent before its children. The application never
-- deletes groups, it deactivates them.
ALTER TABLE "product_group" ADD CONSTRAINT "product_group_parent_fk"
  FOREIGN KEY ("tenant_id", "project_id", "parent_id")
  REFERENCES "public"."product_group" ("tenant_id", "project_id", "id")
  ON DELETE SET NULL ("parent_id");--> statement-breakpoint

-- change_seq (RFC-1 «Синхронизация вниз»), under the project lock of ADR-0019 п. 1 (0011): the
-- directories reach devices through the order streams, accepted orders through `orders` (task O.6).
-- Lines and final lines go with their order: a writer of final lines also sets
-- `sales_order.final_lines_at`, which moves the order's change_seq.
CREATE TRIGGER product_group_change_seq BEFORE INSERT OR UPDATE ON "product_group"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint
CREATE TRIGGER product_group_member_change_seq BEFORE INSERT OR UPDATE ON "product_group_member"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint
CREATE TRIGGER price_list_change_seq BEFORE INSERT OR UPDATE ON "price_list"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint
CREATE TRIGGER product_price_change_seq BEFORE INSERT OR UPDATE ON "product_price"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint
CREATE TRIGGER warehouse_change_seq BEFORE INSERT OR UPDATE ON "warehouse"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint
CREATE TRIGGER stock_change_seq BEFORE INSERT OR UPDATE ON "stock"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint
CREATE TRIGGER counterparty_change_seq BEFORE INSERT OR UPDATE ON "counterparty"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint
CREATE TRIGGER contract_change_seq BEFORE INSERT OR UPDATE ON "contract"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint
CREATE TRIGGER contract_price_rule_change_seq BEFORE INSERT OR UPDATE ON "contract_price_rule"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint
CREATE TRIGGER promo_change_seq BEFORE INSERT OR UPDATE ON "promo"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint
CREATE TRIGGER promo_outlet_change_seq BEFORE INSERT OR UPDATE ON "promo_outlet"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint
CREATE TRIGGER outlet_closed_day_change_seq BEFORE INSERT OR UPDATE ON "outlet_closed_day"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint
-- An order changes its number like sfa_set_change_seq (same project lock), except that the
-- hand-over to the connector does not count: the staff member never sees it, and every attempt of
-- the worker would otherwise send the order to the device again and take the project lock.
CREATE FUNCTION sfa_set_order_change_seq() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND to_jsonb(NEW) - 'change_seq' - 'updated_at' - 'transfer_status' - 'transfer_attempts'
         - 'transfer_error' - 'transferred_at'
       = to_jsonb(OLD) - 'change_seq' - 'updated_at' - 'transfer_status' - 'transfer_attempts'
         - 'transfer_error' - 'transferred_at'
  THEN
    NEW.change_seq := OLD.change_seq;
  ELSE
    PERFORM pg_advisory_xact_lock(hashtextextended('change_seq:' || NEW.project_id::text, 0));
    NEW.change_seq := nextval('change_seq');
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER sales_order_change_seq BEFORE INSERT OR UPDATE ON "sales_order"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_order_change_seq();--> statement-breakpoint

-- Project-level like every table with client data (ADR-0001): a row is visible and writable only
-- when both tenant_id and project_id match the transaction context. Who sees which order (the
-- supervisor's subtree, RFC-7 «Админка») is checked by the service. sfa_platform gets nothing.
--
-- Directories are imported and deactivated, never deleted (RFC-7 «Справочники: загрузка»). An
-- order is inserted once with its lines and never changes, except its status, its hand-over to the
-- connector and the time of its final lines; final lines are replaced as a whole when the connector
-- returns them again (ADR-0128 п. 5).
ALTER TABLE "product_group" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_group" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY product_group_app ON "product_group" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
ALTER TABLE "product_group_member" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_group_member" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY product_group_member_app ON "product_group_member" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
ALTER TABLE "price_list" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "price_list" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY price_list_app ON "price_list" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
ALTER TABLE "product_price" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_price" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY product_price_app ON "product_price" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
ALTER TABLE "warehouse" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "warehouse" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY warehouse_app ON "warehouse" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
ALTER TABLE "stock" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "stock" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY stock_app ON "stock" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
ALTER TABLE "counterparty" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "counterparty" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY counterparty_app ON "counterparty" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
ALTER TABLE "contract" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "contract" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY contract_app ON "contract" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
ALTER TABLE "contract_price_rule" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "contract_price_rule" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY contract_price_rule_app ON "contract_price_rule" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
ALTER TABLE "promo" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "promo" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY promo_app ON "promo" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
ALTER TABLE "promo_outlet" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "promo_outlet" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY promo_outlet_app ON "promo_outlet" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
ALTER TABLE "outlet_closed_day" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "outlet_closed_day" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY outlet_closed_day_app ON "outlet_closed_day" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
ALTER TABLE "sales_order" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sales_order" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY sales_order_app ON "sales_order" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
ALTER TABLE "sales_order_line" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sales_order_line" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY sales_order_line_app ON "sales_order_line" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
ALTER TABLE "sales_order_final_line" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sales_order_final_line" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY sales_order_final_line_app ON "sales_order_final_line" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "product_group", "product_group_member", "price_list",
  "product_price", "warehouse", "stock", "counterparty", "contract", "contract_price_rule", "promo",
  "promo_outlet", "outlet_closed_day" TO sfa_app;--> statement-breakpoint
GRANT SELECT, INSERT ON "sales_order", "sales_order_line" TO sfa_app;--> statement-breakpoint
GRANT UPDATE ("status", "transfer_status", "transfer_attempts", "transfer_error", "transferred_at", "final_lines_at", "updated_at") ON "sales_order" TO sfa_app;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "sales_order_final_line" TO sfa_app;
