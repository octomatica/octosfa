// Starting Testcontainers containers in tests of @sfa/db and @sfa/api (ADR-0037). Docker picks a
// free host port for a container, but on the owner's machine (rootless Docker, several CI runners)
// the port can be taken by the time RootlessKit binds it: "address already in use". Another start
// gets another port.

const PORT_TAKEN = /address already in use|port is already allocated/i;

/** Runs `start` again while it fails on a taken host port, up to `attempts` times in total. */
export async function startContainer<T>(start: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await start();
    } catch (err) {
      if (attempt >= attempts || !PORT_TAKEN.test(String(err))) throw err;
    }
  }
}

/**
 * Statements of a psql script for a `pg` client, one by one (a `DO` block that commits cannot share
 * a query with others): psql meta-commands (`\set …`) are dropped, `:'name'` becomes the quoted
 * value of `vars`, a statement ends at a `;` that ends a line (before any `--` comment) outside `$$` quotes. Enough for the
 * scripts of this repository run by psql elsewhere (`infra/loadtest/history.sql`); not a psql parser.
 */
export function psqlStatements(script: string, vars: Record<string, string>): string[] {
  const statements: string[] = [];
  let current: string[] = [];
  let quoted = false;
  for (const line of script.split("\n")) {
    if (!quoted && line.startsWith("\\")) continue;
    const text = line.replace(/:'([a-z_]+)'/g, (_, name: string) => {
      const value = vars[name];
      if (value === undefined) throw new Error(`psql variable ${name} is not set`);
      return `'${value.replaceAll("'", "''")}'`;
    });
    if ((text.match(/\$\$/g) ?? []).length % 2 === 1) quoted = !quoted;
    current.push(text);
    if (!quoted && /;\s*$/.test(text.replace(/--.*$/, ""))) {
      const statement = current.join("\n").trim();
      if (statement.replace(/--.*$/gm, "").trim() !== "") statements.push(statement);
      current = [];
    }
  }
  if (current.join("\n").replace(/--.*$/gm, "").trim() !== "") {
    throw new Error("psql script: the last statement has no `;`");
  }
  return statements;
}
