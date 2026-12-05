// tools/scripts/check-pr-frozen.ts
import { realpathSync } from "node:fs";
import { argv as argv2 } from "node:process";

// tools/scripts/check-tests-frozen.ts
import { execFileSync, spawnSync } from "node:child_process";
import { lstatSync, mkdtempSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { argv } from "node:process";
var FROZEN_PATTERNS = [
  /(^|\/)(fixtures|fixture|__snapshots__)\//,
  /(^|\/)(?<!^packages\/)test\//,
  /\.spec\.ts$/,
  /^tools\/lint-fixtures\//
];
var LEGACY_FEATURE_FILES = /^ai-plans\/bdd\/.+\.feature\.md$/u;
var DEFAULT_BASE_REF = "origin/main";
var MERGE_TEMP_PREFIX = "pr-frozen-";
var REGULAR_FILE_TYPE = "blob";
var GIT_OUTPUT_LIMIT = 64 * 1024 * 1024;
var USAGE = "usage: check-tests-frozen <red-sha> [--committed]";
var SHORT_SHA_LENGTH = 7;
var REGULAR_FILE = "100644";
var EXECUTABLE_FILE = "100755";
var SYMLINK = "120000";
var GitHistoryError = class extends Error {
  name = "GitHistoryError";
};
function isFrozenPath(filePath) {
  if (LEGACY_FEATURE_FILES.test(filePath)) {
    return false;
  }
  return FROZEN_PATTERNS.some((pattern) => pattern.test(filePath));
}
function git(cwd, args, input) {
  return execFileSync("git", [...args], {
    cwd,
    encoding: "utf8",
    input,
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: GIT_OUTPUT_LIMIT
  });
}
function knowsCommit(cwd, sha) {
  const args = ["rev-parse", "--verify", "--quiet", `${sha}^{commit}`];
  return spawnSync("git", args, { cwd, stdio: "ignore" }).status === 0;
}
function isAncestor(cwd, ancestor, descendant) {
  const args = ["merge-base", "--is-ancestor", ancestor, descendant];
  const { status } = spawnSync("git", args, { cwd, stdio: "ignore" });
  if (status !== 0 && status !== 1) {
    throw new GitHistoryError(
      `git cannot tell whether ${ancestor} is in the history of ${descendant}`
    );
  }
  return status === 0;
}
function mergeBase(cwd, left, right) {
  return git(cwd, ["merge-base", left, right]).trim();
}
function changedPaths(cwd, revisions) {
  const output = git(cwd, ["diff", "-z", "--name-only", "--no-renames", ...revisions, "--"]);
  return output.split("\0").filter((file) => file !== "");
}
function entryOf(cwd, commit, file) {
  const args = ["--literal-pathspecs", "ls-tree", "-z", "--full-tree", commit, "--", file];
  const output = git(cwd, args);
  if (output === "") return void 0;
  const [record = "", ...rest] = output.split("\0").filter((part) => part !== "");
  const tab = record.indexOf("	");
  const [mode, type, id] = record.slice(0, tab).split(" ");
  const isOneEntry = rest.length === 0 && record.slice(tab + 1) === file;
  if (!isOneEntry || mode === void 0 || type === void 0 || id === void 0) {
    throw new GitHistoryError(`git ls-tree gave no single entry for ${file} in ${commit}`);
  }
  return { mode, type, id };
}
function sameEntry(left, right) {
  if (left === void 0 || right === void 0) return left === right;
  return left.mode === right.mode && left.type === right.type && left.id === right.id;
}
function historyOf(cwd, red, base) {
  const mergedBase = mergeBase(cwd, base, "HEAD");
  return { red, redFork: mergeBase(cwd, red, mergedBase), mergedBase };
}
function isInheritedFromBase(cwd, file, history) {
  const headEntry = entryOf(cwd, "HEAD", file);
  return keepsBaseEntry(cwd, file, history, headEntry) || isCleanMergeOfBase(cwd, file, history, headEntry);
}
function keepsBaseEntry(cwd, file, history, headEntry) {
  const atFork = entryOf(cwd, history.redFork, file);
  const atBase = entryOf(cwd, history.mergedBase, file);
  return sameEntry(entryOf(cwd, history.red, file), atFork) && !sameEntry(atFork, atBase) && sameEntry(headEntry, atBase);
}
function isRegularFile(entry) {
  return entry !== void 0 && entry.type === REGULAR_FILE_TYPE;
}
function blobBytes(cwd, id) {
  return execFileSync("git", ["cat-file", "blob", id], {
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: GIT_OUTPUT_LIMIT
  });
}
function cleanMerge(cwd, red, fork, base) {
  const folder = mkdtempSync(path.join(tmpdir(), MERGE_TEMP_PREFIX));
  try {
    const paths = ["ours", "base", "theirs"].map((name) => path.join(folder, name));
    [red, fork, base].forEach((id, index) => {
      writeFileSync(String(paths[index]), blobBytes(cwd, id));
    });
    const merged = spawnSync("git", ["merge-file", "-p", ...paths], {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: GIT_OUTPUT_LIMIT
    });
    return merged.status === 0 ? merged.stdout : void 0;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
function hashOf(cwd, content) {
  return execFileSync("git", ["hash-object", "--stdin"], {
    cwd,
    input: content,
    encoding: "utf8",
    maxBuffer: GIT_OUTPUT_LIMIT
  }).trim();
}
function isCleanMergeOfBase(cwd, file, history, head) {
  const red = entryOf(cwd, history.red, file);
  const fork = entryOf(cwd, history.redFork, file);
  const base = entryOf(cwd, history.mergedBase, file);
  if (!isRegularFile(red) || !isRegularFile(fork) || !isRegularFile(base) || !isRegularFile(head)) {
    return false;
  }
  const sameMode = [fork, base, head].every((entry) => entry.mode === red.mode);
  if (!sameMode || sameEntry(red, fork) || sameEntry(fork, base)) return false;
  const merged = cleanMerge(cwd, red.id, fork.id, base.id);
  return merged !== void 0 && hashOf(cwd, merged) === head.id;
}
function nulPaths(output) {
  return output.split("\0").filter((file) => file !== "");
}
function outstandingPaths(cwd) {
  const untracked = nulPaths(git(cwd, ["ls-files", "-z", "--others", "--exclude-standard"]));
  return [...changedPaths(cwd, ["--cached"]), ...changedPaths(cwd, []), ...untracked];
}
function listChangedPaths(options) {
  const { cwd, sha, committed } = options;
  const outstanding = committed ? [] : outstandingPaths(cwd);
  return [.../* @__PURE__ */ new Set([...changedPaths(cwd, [sha, "HEAD"]), ...outstanding])].sort();
}
function worktreeEntry(cwd, file) {
  const absolute = path.join(cwd, file);
  let stats;
  try {
    stats = lstatSync(absolute);
  } catch {
    return void 0;
  }
  if (stats.isSymbolicLink()) {
    const id2 = git(cwd, ["hash-object", "--stdin"], readlinkSync(absolute)).trim();
    return { mode: SYMLINK, type: "blob", id: id2 };
  }
  if (!stats.isFile()) return void 0;
  const mode = (stats.mode & 73) === 0 ? REGULAR_FILE : EXECUTABLE_FILE;
  const id = git(cwd, ["hash-object", `--path=${file}`, "--", file]).trim();
  return { mode, type: "blob", id };
}
function exemption(cwd, red) {
  if (!knowsCommit(cwd, DEFAULT_BASE_REF)) return void 0;
  if (isAncestor(cwd, red, DEFAULT_BASE_REF)) return void 0;
  try {
    return historyOf(cwd, red, DEFAULT_BASE_REF);
  } catch {
    return "incomparable";
  }
}
function findings(cwd, sha, committed) {
  const history = exemption(cwd, sha);
  if (history === "incomparable") return history;
  const changed = listChangedPaths({ cwd, sha, committed }).filter(isFrozenPath);
  if (history === void 0) return changed;
  const outstanding = new Set(committed ? [] : outstandingPaths(cwd));
  return changed.filter(
    (file) => outstanding.has(file) || !isInheritedFromBase(cwd, file, history) || !(committed || holdsHeadEntry(cwd, file))
  );
}
function holdsHeadEntry(cwd, file) {
  return sameEntry(worktreeEntry(cwd, file), entryOf(cwd, "HEAD", file));
}
function parseArgs(args) {
  const flags = args.filter((arg) => arg.startsWith("--"));
  const positional = args.filter((arg) => !arg.startsWith("--"));
  const sha = positional[0];
  if (sha === void 0 || flags.some((flag) => flag !== "--committed")) return void 0;
  return { sha, committed: flags.includes("--committed") };
}
function resolveCommit(cwd, sha) {
  try {
    git(cwd, ["rev-parse", "--is-inside-work-tree"]);
  } catch {
    console.error("not a git repository");
    return void 0;
  }
  try {
    return git(cwd, ["rev-parse", "--verify", "--quiet", `${sha}^{commit}`]).trim();
  } catch {
    console.error(`unknown commit ${sha}`);
    return void 0;
  }
}
function report(full, violations) {
  const short = full.slice(0, SHORT_SHA_LENGTH);
  if (violations.length > 0) {
    console.error(`frozen paths changed since ${short}:`);
    for (const file of violations) console.error(file);
    return 1;
  }
  console.log(`frozen paths unchanged since ${short}`);
  return 0;
}
function run(args, cwd) {
  const parsed = parseArgs(args);
  if (parsed === void 0) {
    console.error(USAGE);
    return 2;
  }
  const full = resolveCommit(cwd, parsed.sha);
  if (full === void 0) return 2;
  const outcome = findings(cwd, full, parsed.committed);
  if (outcome === "incomparable") {
    console.error(`cannot compare with ${DEFAULT_BASE_REF}`);
    return 2;
  }
  return report(full, outcome);
}
function main(args, cwd) {
  return Promise.resolve(run(args, cwd));
}
if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}

// tools/scripts/check-pr-frozen.ts
var RED_SHA_LINE = /^RED-SHA:[ \t]*([0-9a-f]{7,40})[ \t]*\r?$/gimu;
var ENV_BODY = "PR_BODY";
var ENV_DRAFT = "PR_DRAFT";
var ENV_BASE = "BASE_SHA";
var EXIT_PASS = 0;
var EXIT_VIOLATION = 1;
var EXIT_ERROR = 2;
var SHORT_SHA_LENGTH2 = 7;
var DRAFT_NOTICE = "draft pull request without RED-SHA: frozen paths are not locked yet";
var NOT_NEEDED_NOTICE = "no frozen path changed; no RED-SHA needed";
var NEEDS_BASELINE = "a ready pull request that changes frozen paths needs a RED-SHA line from RED review";
function readBaseline(body) {
  const shas = new Set(
    Array.from(body.matchAll(RED_SHA_LINE), (match) => String(match[1]).toLowerCase())
  );
  if (shas.size > 1) {
    throw new Error(
      `the pull request body holds different RED-SHA lines (${[...shas].join(", ")}); RED review keeps one`
    );
  }
  const [sha] = shas;
  return sha;
}
function report2(heading, files) {
  console.log(heading);
  for (const file of [...files].sort()) {
    console.log(file);
  }
  return EXIT_VIOLATION;
}
function pass(notice) {
  console.log(notice);
  return EXIT_PASS;
}
function checkWithoutBaseline(cwd, baseSha, isDraft) {
  if (isDraft) return pass(DRAFT_NOTICE);
  const prFrozen = changedPaths(cwd, [`${baseSha}...HEAD`]).filter(isFrozenPath);
  return prFrozen.length === 0 ? pass(NOT_NEEDED_NOTICE) : report2(NEEDS_BASELINE, prFrozen);
}
function verifyBaseline(cwd, redSha, baseSha) {
  if (!knowsCommit(cwd, redSha)) {
    return { code: EXIT_ERROR, message: `unknown commit ${redSha}` };
  }
  if (!isAncestor(cwd, redSha, "HEAD")) {
    const message = `RED-SHA ${redSha} is not in the history of the pull request head`;
    return { code: EXIT_VIOLATION, message };
  }
  if (isAncestor(cwd, redSha, baseSha)) {
    const message = `RED-SHA ${redSha} is in the history of the base branch; it must name the RED commit of this pull request`;
    return { code: EXIT_VIOLATION, message };
  }
  return void 0;
}
function checkAgainstBaseline(cwd, redSha, baseSha) {
  const refusal = verifyBaseline(cwd, redSha, baseSha);
  if (refusal !== void 0) {
    console.log(refusal.message);
    return refusal.code;
  }
  const history = historyOf(cwd, redSha, baseSha);
  const violations = changedPaths(cwd, [redSha, "HEAD"]).filter(isFrozenPath).filter((file) => !isInheritedFromBase(cwd, file, history));
  const short = redSha.slice(0, SHORT_SHA_LENGTH2);
  return violations.length === 0 ? pass(`frozen paths unchanged since ${short}`) : report2(`frozen paths changed since ${short}:`, violations);
}
function gate(env, cwd) {
  const baseSha = env[ENV_BASE];
  if (baseSha === void 0 || baseSha === "") {
    console.error(`${ENV_BASE} is missing; usage: set ${ENV_BODY}, ${ENV_DRAFT} and ${ENV_BASE}`);
    return EXIT_ERROR;
  }
  const redSha = readBaseline(env[ENV_BODY] ?? "");
  return redSha === void 0 ? checkWithoutBaseline(cwd, baseSha, env[ENV_DRAFT] === "true") : checkAgainstBaseline(cwd, redSha, baseSha);
}
function main2(env, cwd) {
  try {
    return Promise.resolve(gate(env, cwd));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return Promise.resolve(EXIT_ERROR);
  }
}
if (argv2[1] !== void 0 && realpathSync(argv2[1]) === import.meta.filename) {
  process.exitCode = await main2(process.env, process.cwd());
}
export {
  ENV_BASE,
  ENV_BODY,
  ENV_DRAFT,
  RED_SHA_LINE,
  main2 as main
};
