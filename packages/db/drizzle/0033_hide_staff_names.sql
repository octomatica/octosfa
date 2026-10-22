-- Task 5.11 (ADR-0074 п. 5): the project setting «Hide staff names from the client». Adds a column
-- with a default; existing projects keep showing names. Rolling back is dropping the column.
ALTER TABLE "project" ADD COLUMN "hide_staff_names" boolean DEFAULT false NOT NULL;
