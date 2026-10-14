// Minimal shell-command parsing for the pre-commit hook: finds real `git commit` invocations
// (not `echo "git commit"`, not `git commit-tree`) and the flags that change what gets committed.

/** Split a command line into segments (on && || ; | newline) of tokens, honoring quotes. */
export function tokenize(command) {
  const segments = [];
  let tokens = [];
  let cur = "";
  let has = false;
  let quote = null;
  const pushToken = () => {
    if (has) tokens.push(cur);
    cur = "";
    has = false;
  };
  const pushSegment = () => {
    pushToken();
    if (tokens.length > 0) segments.push(tokens);
    tokens = [];
  };
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === "\\" && quote === '"' && i + 1 < command.length) cur += command[++i];
      else cur += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      has = true;
    } else if (c === "\\" && i + 1 < command.length) {
      cur += command[++i];
      has = true;
    } else if (c === " " || c === "\t") {
      pushToken();
    } else if (c === "&" || c === "|" || c === ";" || c === "\n") {
      pushSegment();
    } else {
      cur += c;
      has = true;
    }
  }
  pushSegment();
  return segments;
}

const GLOBAL_OPTS_WITH_ARG = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace"]);
const COMMIT_OPTS_WITH_ARG = new Set([
  "-m",
  "-F",
  "-C",
  "-c",
  "-t",
  "--message",
  "--file",
  "--author",
  "--date",
  "--template",
  "--reuse-message",
  "--reedit-message",
  "--cleanup",
  "--fixup",
  "--squash",
  "--trailer",
  "--gpg-sign",
  "-S",
  "--pathspec-from-file",
]);
const SHORT_WITH_ARG = new Set(["m", "F", "C", "c", "t"]);

/** Returns { sub, args } for a `git ...` segment, or null if the segment is not git. */
function gitSubcommand(tokens) {
  let i = 0;
  while (i < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i])) i++; // env prefixes
  if (tokens[i] !== "git") return null;
  i++;
  while (i < tokens.length && tokens[i].startsWith("-")) {
    i += GLOBAL_OPTS_WITH_ARG.has(tokens[i]) ? 2 : 1;
  }
  return tokens[i] === undefined ? null : { sub: tokens[i], args: tokens.slice(i + 1) };
}

function parseCommitArgs(args) {
  let all = false;
  const paths = [];
  let afterDashes = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (afterDashes) paths.push(a);
    else if (a === "--") afterDashes = true;
    else if (a === "--all") all = true;
    else if (a.startsWith("--")) {
      if (COMMIT_OPTS_WITH_ARG.has(a) && !a.includes("=")) i++;
    } else if (a.startsWith("-") && a.length > 1) {
      for (const ch of a.slice(1)) {
        if (ch === "a") all = true;
        if (SHORT_WITH_ARG.has(ch)) {
          // `-m msg` consumes the next token unless the value is glued (`-mmsg`).
          if (a.endsWith(ch)) i++;
          break;
        }
      }
    } else paths.push(a);
  }
  return { all, paths };
}

/**
 * Analyze a Bash command.
 * -> { isCommit, all, paths, stagesFiles }
 *   isCommit    a real `git commit` appears
 *   all         `-a` / `--all` (tracked modifications get committed)
 *   paths       explicit pathspecs given to commit
 *   stagesFiles `git add/rm/mv` in the same command (files staged right before the commit)
 */
export function analyzeCommand(command) {
  const result = { isCommit: false, all: false, paths: [], stagesFiles: false };
  for (const tokens of tokenize(command)) {
    const g = gitSubcommand(tokens);
    if (!g) continue;
    if (g.sub === "commit") {
      const p = parseCommitArgs(g.args);
      result.isCommit = true;
      result.all ||= p.all;
      result.paths.push(...p.paths);
    } else if (["add", "rm", "mv"].includes(g.sub)) {
      result.stagesFiles = true;
    }
  }
  return result;
}
