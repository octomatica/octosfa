// One Postgres container per test run, migrated once into a template database as the schema owner
// (ADR-0007), like packages/db/test. Test files clone the template (`migratedDatabase`).
import { runMigrations, setRolePasswords } from "@sfa/db/migrate";
import { startContainer } from "@sfa/db/testing";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import type { TestProject } from "vitest/node";
import {
  asOwner,
  CREATE_OWNER_SQL,
  OWNER_ROLE,
  ROLE_PASSWORD,
  TEMPLATE_DB,
  withDatabase,
} from "./db.ts";

declare module "vitest" {
  export interface ProvidedContext {
    /** Superuser URL of the test container: only for creating databases. */
    pgUrl: string;
  }
}

let container: StartedPostgreSqlContainer | undefined;

export async function setup(project: TestProject): Promise<void> {
  // Same version as infra/compose.yaml.
  container = await startContainer(() => new PostgreSqlContainer("postgres:16.10-alpine").start());
  const pgUrl = container.getConnectionUri();
  const client = new pg.Client({ connectionString: pgUrl });
  await client.connect();
  await client.query(CREATE_OWNER_SQL);
  await client.query(`CREATE DATABASE ${TEMPLATE_DB} OWNER ${OWNER_ROLE}`);
  await client.end();
  const templateUrl = asOwner(withDatabase(pgUrl, TEMPLATE_DB));
  await runMigrations(templateUrl);
  await setRolePasswords(templateUrl, { sfa_app: ROLE_PASSWORD, sfa_platform: ROLE_PASSWORD });
  project.provide("pgUrl", pgUrl);
}

export async function teardown(): Promise<void> {
  await container?.stop();
}
