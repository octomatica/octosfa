-- Slice 2 (task 2.4): grants, row-level security and `change_seq` of the new tables. Sensitive:
-- RLS policies and grants. New objects only, no data is changed; rolling back is dropping the
-- tables of 0013_slice2_tables.sql, which nothing else refers to yet.
--
-- Every new table is project-level (ADR-0001 «Уровни контекста»): a row is visible and writable
-- only when both tenant_id and project_id match the transaction context. sfa_platform gets nothing
-- (ADR-0001: no access to project data tables).

-- change_seq (RFC-1 «Синхронизация вниз»), under the project lock of ADR-0019 п. 1 (0011): SKU,
-- lists, the items of static lists and the assortment reach devices through the `products`,
-- `product_lists` and `outlet_assortment` streams (RFC-1). Matrix rules, SKU attribute
-- descriptions and the draft stay on the server.
CREATE TRIGGER product_change_seq BEFORE INSERT OR UPDATE ON "product"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint
CREATE TRIGGER product_list_change_seq BEFORE INSERT OR UPDATE ON "product_list"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint
CREATE TRIGGER product_list_item_change_seq BEFORE INSERT OR UPDATE ON "product_list_item"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint
CREATE TRIGGER outlet_assortment_change_seq BEFORE INSERT OR UPDATE ON "outlet_assortment"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint

-- Row-level security with FORCE on every new table.
ALTER TABLE "product" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_attribute" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_attribute" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_list" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_list" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_list_item" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_list_item" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_list_rule" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_list_rule" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "outlet_assortment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "outlet_assortment" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "config_draft" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "config_draft" FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- Catalog (modules `catalog`, `sync`): imported and updated, never deleted — deactivated (RFC-0).
-- The assortment is recomputed by the server; a SKU that leaves it is deactivated, so devices learn
-- about it through change_seq.
GRANT SELECT, INSERT, UPDATE ON "product" TO sfa_app;--> statement-breakpoint
CREATE POLICY product_app ON "product" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "product_attribute" TO sfa_app;--> statement-breakpoint
CREATE POLICY product_attribute_app ON "product_attribute" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "product_list" TO sfa_app;--> statement-breakpoint
CREATE POLICY product_list_app ON "product_list" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "product_list_item" TO sfa_app;--> statement-breakpoint
CREATE POLICY product_list_item_app ON "product_list_item" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "outlet_assortment" TO sfa_app;--> statement-breakpoint
CREATE POLICY outlet_assortment_app ON "outlet_assortment" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint

-- Matrix rules: a repeated import of the matrix file replaces the rules of the list (ADR-0023, В4),
-- so they are deleted, not deactivated. Rules are not a directory: devices never receive them and
-- visits and reports never refer to them; the assortment computed from them is kept above.
GRANT SELECT, INSERT, DELETE ON "product_list_rule" TO sfa_app;--> statement-breakpoint
CREATE POLICY product_list_rule_app ON "product_list_rule" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint

-- Draft (module `config`): created on the first save and then overwritten; never deleted, so its
-- revision keeps growing across «Отменить изменения» and publications.
GRANT SELECT, INSERT, UPDATE ON "config_draft" TO sfa_app;--> statement-breakpoint
CREATE POLICY config_draft_app ON "config_draft" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());
