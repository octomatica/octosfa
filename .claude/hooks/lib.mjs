// Shared helpers for Claude Code hooks (RFC-3 "Хуки").
// Hooks read the tool-call JSON from stdin and signal failure with exit code 2 + stderr,
// which Claude Code feeds back to the agent.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

export const root = resolve(process.env.CLAUDE_PROJECT_DIR ?? process.cwd());

export function readInput() {
  try {
    return JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return {};
  }
}

/** Nearest package that owns `file`: { kind: "ts" | "dart" | "flutter", dir, name } or null. */
export function packageOf(file) {
  let dir = dirname(resolve(root, file));
  while (dir.startsWith(root) && dir !== root) {
    if (existsSync(join(dir, "pubspec.yaml"))) {
      const flutter = /sdk:\s*flutter/.test(readFileSync(join(dir, "pubspec.yaml"), "utf8"));
      return { kind: flutter ? "flutter" : "dart", dir, name: relative(root, dir) };
    }
    if (existsSync(join(dir, "package.json"))) {
      const name = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name;
      return { kind: "ts", dir, name };
    }
    dir = dirname(dir);
  }
  return null;
}

/**
 * Runs a command, streaming its output to stderr. Returns true on success.
 * A missing tool (ENOENT, e.g. no fvm in a cloud session) is a warning, not a failure:
 * the hook must not block every edit/commit, CI is the hard gate.
 */
export function run(cmd, args, cwd = root) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8" });
  if (r.error?.code === "ENOENT") {
    process.stderr.write(
      `WARNING: '${cmd}' not found (${r.error.message}); check skipped: ${cmd} ${args.join(" ")}\n`,
    );
    return true;
  }
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ? `\n${r.error.message}` : ""}`;
  if (r.status !== 0) {
    process.stderr.write(`$ ${cmd} ${args.join(" ")}\n${out}\n`);
    return false;
  }
  return true;
}

export const pnpm = (args, cwd) => run("corepack", ["pnpm", ...args], cwd);
