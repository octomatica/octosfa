-- Hash of the body of PUT /tasks/{uuid} (task 4.6, ADR-0054 п. 2): an empty column, no data is changed.
-- Covered by the table-level INSERT of sfa_app; never updated. Sensitive: change only in a PR labelled `sensitive`.
ALTER TABLE "visit_task" ADD COLUMN "content_hash" text;
