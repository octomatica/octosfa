import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeCommand } from "./command-parse.mjs";

const commit = (cmd) => analyzeCommand(cmd).isCommit;

test("plain and option-prefixed commits are detected", () => {
  assert.equal(commit('git commit -m "msg"'), true);
  assert.equal(commit("git -C apps/mobile commit -m x"), true);
  assert.equal(commit("git -c user.name=x commit -m x"), true);
  assert.equal(commit("git --no-pager commit"), true);
  assert.equal(commit("GIT_AUTHOR_NAME=x git commit -m x"), true);
  assert.equal(commit('git add -A && git commit -m "x"'), true);
  assert.equal(commit("cd foo; git commit -m x"), true);
});

test("look-alikes are ignored", () => {
  assert.equal(commit('echo "git commit"'), false);
  assert.equal(commit('gh pr create --body "run git commit later"'), false);
  assert.equal(commit("git commit-tree abc"), false);
  assert.equal(commit("git status"), false);
  assert.equal(commit("ls"), false);
  assert.equal(commit(""), false);
  assert.equal(commit("git log --grep commit"), false);
});

test("-a / --all / combined short flags set all", () => {
  assert.equal(analyzeCommand("git commit -a -m x").all, true);
  assert.equal(analyzeCommand("git commit -am x").all, true);
  assert.equal(analyzeCommand("git commit --all -m x").all, true);
  assert.equal(analyzeCommand("git commit -sa -m x").all, true);
  assert.equal(analyzeCommand('git commit -m "a b -a"').all, false);
  assert.equal(analyzeCommand("git commit -m x").all, false);
});

test("pathspecs given to commit are collected, option values are not", () => {
  assert.deepEqual(analyzeCommand("git commit -m msg apps/api/src/a.ts").paths, [
    "apps/api/src/a.ts",
  ]);
  assert.deepEqual(analyzeCommand("git commit -m msg -- a.ts b.ts").paths, ["a.ts", "b.ts"]);
  assert.deepEqual(analyzeCommand("git commit --message=msg --amend").paths, []);
  assert.deepEqual(analyzeCommand("git commit -F file.txt").paths, []);
});

test("git add in the same command is reported", () => {
  assert.equal(analyzeCommand("git add -A && git commit -m x").stagesFiles, true);
  assert.equal(analyzeCommand("git commit -m x").stagesFiles, false);
  assert.equal(analyzeCommand("git status && git add a.ts").stagesFiles, true);
});
