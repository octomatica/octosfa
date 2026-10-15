import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import type { TestProject } from "vitest/node";
import { runMigrations, setRolePasswords } from "../src/migrate.ts";
import { ROLE_PASSWORD, TEMPLATE_DB, withDatabase } from "./constants.ts";

// Same version as infra/compose.yaml.
const IMAGE = "postgres:16.10-alpine";

declare module "vitest" {
  export interface ProvidedContext {
    /** Superuser URL of the test container (plays the schema owner). */
    pgUrl: string;
  }
}

let container: StartedPostgreSqlContainer | undefined;

// Roles are cluster-wide: create them once here (migrated template database), so test files
// running in parallel never race on CREATE ROLE / ALTER ROLE.
export async function setup(project: TestProject): Promise<void> {
  container = await new PostgreSqlContainer(IMAGE).start();
  const pgUrl = container.getConnectionUri();
  const templateUrl = withDatabase(pgUrl, TEMPLATE_DB);
  const client = new pg.Client({ connectionString: pgUrl });
  await client.connect();
  await client.query(`CREATE DATABASE ${TEMPLATE_DB}`);
  await client.end();
  await runMigrations(templateUrl);
  await setRolePasswords(templateUrl, { sfa_app: ROLE_PASSWORD, sfa_platform: ROLE_PASSWORD });
  project.provide("pgUrl", pgUrl);
}

export async function teardown(): Promise<void> {
  await container?.stop();
}
