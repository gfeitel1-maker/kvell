/**
 * Does a pull request change only comments? For a typing batch (this skill), it compares every file
 * the branch changes under core/screens/ and salesforce/force-app/ with the same file where the branch
 * left main, as code with comments, layout and brackets dropped. A cast written
 * `/** @type {X} *\/ (value)` reads the same as `value`.
 *
 *   node skills/change/type-a-screen/same-code.mjs [base]     (base defaults to origin/main)
 *
 * It prints one line a file and exits 0 only when every file there is the same code. A file that
 * isn't JavaScript (markup, styles, Apex, metadata) counts as changed, as does a file added or removed.
 */
import { execFileSync } from "node:child_process";
import process from "node:process";
import { log } from "node:console";
import { parseSync } from "@babel/core";

const PLACES = ["core/screens/", "salesforce/force-app/"];

/** The file's code as a tree with no comments, positions or brackets; a file that won't parse throws. */
export function codeOf(text) {
  const ast = parseSync(text, {
    configFile: false,
    babelrc: false,
    sourceType: "module",
    parserOpts: { plugins: ["decorators", "classProperties"] },
  });
  return JSON.stringify(ast.program, (key, value) =>
    [
      "start",
      "end",
      "loc",
      "range",
      "extra",
      "leadingComments",
      "trailingComments",
      "innerComments",
      "comments",
    ].includes(key)
      ? undefined
      : value,
  );
}

/** True when two versions of a JavaScript file are the same code. */
export function sameCode(before, after) {
  return codeOf(before) === codeOf(after);
}

function git(...args) {
  return execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
}

function shown(ref, file) {
  try {
    return git("show", `${ref}:${file}`);
  } catch {
    return null;
  }
}

function main() {
  const base = process.argv[2] || "origin/main";
  const from = git("merge-base", base, "HEAD").trim();
  const files = git("diff", "--name-only", from, "HEAD")
    .split("\n")
    .filter((f) => PLACES.some((p) => f.startsWith(p)));
  let changed = 0;
  for (const f of files) {
    const before = shown(from, f);
    const after = shown("HEAD", f);
    let verdict;
    if (before === null || after === null)
      verdict = before === null ? "added" : "removed";
    else if (!/\.m?js$/.test(f)) verdict = "changed (not JavaScript)";
    else verdict = sameCode(before, after) ? "same code" : "code changed";
    if (verdict !== "same code") changed++;
    log(`${verdict}: ${f}`);
  }
  if (!files.length)
    log("No file under core/screens/ or salesforce/force-app/ changed.");
  log(
    changed
      ? `${changed} file(s) change more than comments.`
      : "Comments only.",
  );
  process.exit(changed ? 1 : 0);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
