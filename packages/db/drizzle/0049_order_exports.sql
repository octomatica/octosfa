-- Task O.10 (ADR-0136): an export of the orders of the admin list to Excel. Extends the enum only:
-- existing rows and rights do not change; the CHECK report_export_excel_report already allows a
-- kind other than excel without a report.
ALTER TYPE "public"."report_export_kind" ADD VALUE 'orders';
