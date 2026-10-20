import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import type { TestProject } from "vitest/node";
import { runMigrations, setRolePasswords } from "../src/migrate.ts";
import { startContainer } from "../src/testing.ts";
import {
  asOwner,
  CREATE_OWNER_SQL,
  OWNER_ROLE,
  ROLE_PASSWORD,
  TEMPLATE_DB,
  withDatabase,
} from "./constants.ts";

// Same version as infra/compose.yaml.
export const IMAGE = "postgres:16.10-alpine";

declare module "vitest" {
  export interface ProvidedContext {
    /** Superuser URL of the test container: only for creating databases. */
    pgUrl: string;
  }
}

let container: StartedPostgreSqlContainer | undefined;

// Roles are cluster-wide: create them once here (migrated template database, as the owner), so
// test files running in parallel never race on CREATE ROLE / ALTER ROLE.
export async function setup(project: TestProject): Promise<void> {
  container = await startContainer(() => new PostgreSqlContainer(IMAGE).start());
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
