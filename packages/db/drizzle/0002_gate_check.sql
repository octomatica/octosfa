-- Verification only (S0-D6): required column without default on a table with rows.
ALTER TABLE "tenant" ADD COLUMN "region" text NOT NULL;
