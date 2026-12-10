// tools/scripts/check-pr-frozen.ts
import { argv } from "node:process";

// packages/kernel/src/panic.ts
function panic(thrown) {
  throw thrown;
}

// packages/kernel/src/named-error.ts
var MESSAGE_HOOK = /* @__PURE__ */ Symbol.for("@better-effect/kernel/named-error-message");
function isNamedErrorConstructor(value) {
  return typeof value === "function";
}
function isMessageHook(value) {
  return typeof value === "function";
}
function NamedError(tag) {
  class NamedBase extends Error {
    constructor(fields = {}) {
      const own = Reflect.get(fields, "message");
      const hook = Object.getOwnPropertyDescriptor(new.target, MESSAGE_HOOK)?.value;
      const fallback = isMessageHook(hook) ? hook(fields) : tag;
      super(typeof own === "string" ? own : fallback);
      for (const key of Reflect.ownKeys(fields)) {
        if (!Object.prototype.propertyIsEnumerable.call(fields, key)) continue;
        if (key === "name") continue;
        Object.defineProperty(this, key, {
          value: Reflect.get(fields, key),
          enumerable: true,
          writable: false,
          configurable: false
        });
      }
    }
    toJSON() {
      const wire = { name: tag };
      for (const key of Object.keys(this)) wire[key] = Reflect.get(this, key);
      return wire;
    }
  }
  Object.defineProperty(NamedBase.prototype, "name", {
    value: tag,
    enumerable: false,
    writable: false,
    configurable: true
  });
  const base = NamedBase;
  return isNamedErrorConstructor(base) ? base : panic(new TypeError("NamedBase is not a class"));
}
var TimeoutBase = NamedError("TimeoutLimitError");
var TimeoutLimitError = class extends TimeoutBase {
};
Object.defineProperty(TimeoutLimitError, MESSAGE_HOOK, {
  value: (fields) => `timed out after ${String(Reflect.get(fields, "ms"))} ms`,
  enumerable: false,
  writable: false,
  configurable: false
});

// packages/kernel/src/result.ts
function ok(value) {
  return { kind: "ok", value };
}
function err(error) {
  return { kind: "failure", error };
}
var UnwrapError = class extends NamedError("UnwrapError") {
};
function causeOf(result) {
  switch (result.kind) {
    case "failure":
      return result.error;
    case "defect":
      return result.defect;
    case "aborted":
      return result.reason;
    default:
      return result;
  }
}

// packages/kernel/src/guards.ts
function errorMessage(thrown) {
  return thrown instanceof Error ? thrown.message : String(thrown);
}
function errorCode(thrown) {
  return thrown instanceof Error && "code" in thrown && typeof thrown.code === "string" ? thrown.code : void 0;
}
function outcomeMessage(outcome) {
  if (outcome.kind === "ok") return "";
  return outcome.kind === "failure" ? outcome.error.message : errorMessage(causeOf(outcome));
}

// packages/kernel/src/settle-sync.ts
function settleSync(call) {
  try {
    return ok(call());
  } catch (error) {
    return { kind: "defect", defect: error };
  }
}

// packages/kernel/src/airlock-sync.ts
function airlockSync(call, toFailure) {
  const called = settleSync(call);
  if (called.kind !== "defect") return called;
  const mapped = settleSync(() => toFailure(called.defect));
  if (mapped.kind === "defect") {
    return { kind: "defect", defect: mapped.defect, errors: [called.defect] };
  }
  const failure = mapped.value;
  return failure === void 0 ? called : err(failure);
}

// tools/scripts/airlocks/git.ts
import { spawnSync } from "node:child_process";
var GitError = class extends NamedError("GitError") {
};
var SHORT_SHA_LENGTH = 7;
var GIT_OUTPUT_LIMIT = 256 * 1024 * 1024;
var STATUS_YES = 0;
var STATUS_NO = 1;
function gitRunSync(cwd, args, options = {}) {
  const spawned = airlockSync(
    () => spawnSync("git", [...args], {
      cwd,
      env: options.env,
      input: options.input,
      maxBuffer: GIT_OUTPUT_LIMIT
    }),
    (thrown) => new GitError({ message: errorMessage(thrown) })
  );
  if (spawned.kind !== "ok") return spawned;
  const { error, status, stdout, stderr } = spawned.value;
  if (error !== void 0) return err(new GitError({ message: error.message }));
  return ok({ status, stdout, stderr: stderr.toString("utf8").trim() });
}
function gitBytesSync(cwd, args, options = {}) {
  const ran = gitRunSync(cwd, args, options);
  if (ran.kind !== "ok") return ran;
  if (ran.value.status === STATUS_YES) return ok(ran.value.stdout);
  const { status, stderr } = ran.value;
  const detail = stderr === "" ? `ended with status ${String(status)}` : stderr;
  return err(new GitError({ message: `git ${args.join(" ")}: ${detail}` }));
}
function gitSync(cwd, args, options = {}) {
  const bytes = gitBytesSync(cwd, args, options);
  return bytes.kind === "ok" ? ok(bytes.value.toString("utf8")) : bytes;
}
async function git(cwd, args, input) {
  return Promise.resolve(gitSync(cwd, args, { input }));
}
function succeeded(cwd, args) {
  const ran = gitRunSync(cwd, args);
  if (ran.kind !== "ok") return ran;
  if (ran.value.status === STATUS_YES) return ok(true);
  if (ran.value.status === STATUS_NO) return ok(false);
  const message = `git ${args.join(" ")}: ended with status ${String(ran.value.status)}`;
  return err(new GitError({ message }));
}
function merged(cwd, commits) {
  const args = [
    "merge-tree",
    "--write-tree",
    "--name-only",
    "-z",
    `--merge-base=${commits.base}`,
    commits.ours,
    commits.theirs
  ];
  const ran = gitRunSync(cwd, args);
  if (ran.kind !== "ok") return ran;
  const { status, stdout, stderr } = ran.value;
  if (status !== STATUS_YES && status !== STATUS_NO) {
    const reason = stderr === "" ? `ended with status ${String(status)}` : stderr;
    return err(new GitError({ message: `git merge-tree: ${reason}` }));
  }
  const [tree = "", ...names] = stdout.toString("utf8").split("\0");
  const firstBreak = names.indexOf("");
  const conflicted = firstBreak === -1 ? names : names.slice(0, firstBreak);
  return ok({ tree, conflicted });
}
async function gitSucceeds(cwd, args) {
  return Promise.resolve(succeeded(cwd, args));
}
async function mergeTree(cwd, commits) {
  return Promise.resolve(merged(cwd, commits));
}

// tools/scripts/frozen-diff.ts
var FROZEN_PATTERNS = [
  /(^|\/)(fixtures|fixture|__snapshots__)\//,
  /(^|\/)(?<!^packages\/)test\//,
  /\.spec\.ts$/,
  /^tools\/lint-fixtures\//
];
var LEGACY_FEATURE_FILES = /^ai-plans\/bdd\/.+\.feature\.md$/u;
var RawDiffError = class extends NamedError("RawDiffError") {
};
var RAW_HEADER_FIELDS = 5;
var UNREADABLE_RECORD = "unreadable raw diff record";
var ZERO_ID = /^0+$/u;
function isFrozenPath(filePath) {
  if (LEGACY_FEATURE_FILES.test(filePath)) {
    return false;
  }
  return FROZEN_PATTERNS.some((pattern) => pattern.test(filePath));
}
function nulPaths(output) {
  return output.split("\0").filter((file) => file !== "");
}
var unreadable = (header) => err(new RawDiffError({ message: `${UNREADABLE_RECORD}: ${header}` }));
function rawHeader(header) {
  const fields = header.startsWith(":") ? header.slice(1).split(" ") : [];
  return fields.length < RAW_HEADER_FIELDS ? [] : fields;
}
function recordAt(tokens, index) {
  const [sourceMode = "", targetMode = "", sourceId = "", targetId = "", status = ""] = rawHeader(
    String(tokens[index])
  );
  const count = status.startsWith("R") || status.startsWith("C") ? 2 : 1;
  const paths = tokens.slice(index + 1, index + 1 + count);
  if (status === "" || paths.length !== count) return void 0;
  return { status, sourceMode, targetMode, sourceId, targetId, paths };
}
function parseRawDiff(output) {
  const tokens = nulPaths(output);
  const records = [];
  let index = 0;
  while (index < tokens.length) {
    const record = recordAt(tokens, index);
    if (record === void 0) return unreadable(String(tokens[index]));
    records.push(record);
    index += 1 + record.paths.length;
  }
  return ok(records);
}
function endpointOf(record) {
  const [file = ""] = record.paths;
  if (!isFrozenPath(file)) return {};
  if (record.status === "D" && !ZERO_ID.test(record.sourceId)) {
    return { removed: { path: file, key: `${record.sourceMode} ${record.sourceId}` } };
  }
  if (record.status === "A" && !ZERO_ID.test(record.targetId)) {
    return { added: { path: file, key: `${record.targetMode} ${record.targetId}` } };
  }
  return {};
}
function endpointsOf(records) {
  const listed = [];
  const removed = [];
  const added = [];
  for (const record of records) {
    const endpoint = endpointOf(record);
    if (endpoint.removed !== void 0) removed.push(endpoint.removed);
    else if (endpoint.added !== void 0) added.push(endpoint.added);
    else listed.push(...record.paths);
  }
  return { listed, removed, added };
}
async function readDiffEndpoints(cwd, revisions) {
  const output = await git(cwd, [
    "diff",
    "-z",
    "--raw",
    "--no-abbrev",
    "--no-renames",
    ...revisions,
    "--"
  ]);
  if (output.kind !== "ok") return output;
  const records = parseRawDiff(output.value);
  return records.kind === "ok" ? ok(endpointsOf(records.value)) : records;
}
function groupByKey(endpoints) {
  const groups = /* @__PURE__ */ new Map();
  for (const { path: file, key } of endpoints) {
    groups.set(key, [...groups.get(key) ?? [], file].toSorted());
  }
  return groups;
}
function unpairedPaths(removed, added) {
  const removedGroups = groupByKey(removed);
  const addedGroups = groupByKey(added);
  const keys = /* @__PURE__ */ new Set([...removedGroups.keys(), ...addedGroups.keys()]);
  return [...keys].flatMap((key) => {
    const gone = removedGroups.get(key) ?? [];
    const came = addedGroups.get(key) ?? [];
    const paired = Math.min(gone.length, came.length);
    return [...gone.slice(paired), ...came.slice(paired)];
  });
}
function filterEndpoints(endpoints, keep) {
  return {
    listed: endpoints.listed.filter(keep),
    removed: endpoints.removed.filter((endpoint) => keep(endpoint.path)),
    added: endpoints.added.filter((endpoint) => keep(endpoint.path))
  };
}
function frozenChanges(endpoints) {
  const listed = endpoints.listed.filter(isFrozenPath);
  const unpaired = unpairedPaths(endpoints.removed, endpoints.added);
  return [.../* @__PURE__ */ new Set([...listed, ...unpaired])].toSorted();
}
function frozenFiles(endpoints) {
  const files = [
    ...endpoints.listed,
    ...endpoints.removed.map((endpoint) => endpoint.path),
    ...endpoints.added.map((endpoint) => endpoint.path)
  ];
  return [...new Set(files.filter(isFrozenPath))];
}

// tools/scripts/airlocks/script-io.ts
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";

// tools/scripts/script-io-error.ts
var ScriptIoError = class extends NamedError("ScriptIoError") {
};

// tools/scripts/airlocks/script-io.ts
var MISSING_CODE = "ENOENT";
var NOT_DIRECTORY_CODE = "ENOTDIR";
var ABSENT_SLOT_CODES = Object.freeze([
  MISSING_CODE,
  NOT_DIRECTORY_CODE
]);
function failed(message, thrown) {
  return new ScriptIoError({ message, code: errorCode(thrown) });
}
function attempt(call, message) {
  return airlockSync(call, (thrown) => failed(message(thrown), thrown));
}
function realPath(file) {
  return attempt(
    () => realpathSync(file),
    (thrown) => errorMessage(thrown)
  );
}

// tools/scripts/frozen-history.ts
var FrozenGateError = class extends NamedError("FrozenGateError") {
};
var REGULAR_FILE_TYPE = "blob";
var EXIT_ERROR = 2;
var refuse = (message) => err(new FrozenGateError({ message }));
async function runAsEntry(script, own, start) {
  if (script === void 0) return void 0;
  const entry = realPath(script);
  if (entry.kind !== "ok") {
    console.error(outcomeMessage(entry));
    return EXIT_ERROR;
  }
  return entry.value === own ? start() : void 0;
}
async function knowsCommit(cwd, sha) {
  return gitSucceeds(cwd, ["rev-parse", "--verify", "--quiet", `${sha}^{commit}`]);
}
async function isAncestor(cwd, ancestor, descendant) {
  const answer = await gitSucceeds(cwd, ["merge-base", "--is-ancestor", ancestor, descendant]);
  return answer.kind === "failure" ? refuse(`git cannot tell whether ${ancestor} is in the history of ${descendant}`) : answer;
}
async function mergeBase(cwd, left, right) {
  const output = await git(cwd, ["merge-base", left, right]);
  return output.kind === "ok" ? ok(output.value.trim()) : output;
}
async function entryOf(cwd, commit, file) {
  const args = ["--literal-pathspecs", "ls-tree", "-z", "--full-tree", commit, "--", file];
  const output = await git(cwd, args);
  if (output.kind !== "ok") return output;
  if (output.value === "") return ok(void 0);
  const [record = "", ...rest] = output.value.split("\0").filter((part) => part !== "");
  const tab = record.indexOf("	");
  const [mode, type, id] = record.slice(0, tab).split(" ");
  const isOneEntry = rest.length === 0 && record.slice(tab + 1) === file;
  if (!isOneEntry || mode === void 0 || type === void 0 || id === void 0) {
    return refuse(`git ls-tree gave no single entry for ${file} in ${commit}`);
  }
  return ok({ mode, type, id });
}
function sameEntry(left, right) {
  if (left === void 0 || right === void 0) return left === right;
  return left.mode === right.mode && left.type === right.type && left.id === right.id;
}
async function historyOf(cwd, red, base) {
  const mergedBase = await mergeBase(cwd, base, "HEAD");
  if (mergedBase.kind !== "ok") return mergedBase;
  const redFork = await mergeBase(cwd, red, mergedBase.value);
  if (redFork.kind !== "ok") return redFork;
  return ok({ red, redFork: redFork.value, mergedBase: mergedBase.value });
}
async function versionsOf(cwd, file, history) {
  const red = await entryOf(cwd, history.red, file);
  if (red.kind !== "ok") return red;
  const fork = await entryOf(cwd, history.redFork, file);
  if (fork.kind !== "ok") return fork;
  const base = await entryOf(cwd, history.mergedBase, file);
  if (base.kind !== "ok") return base;
  const head = await entryOf(cwd, "HEAD", file);
  if (head.kind !== "ok") return head;
  return ok({ red: red.value, fork: fork.value, base: base.value, head: head.value });
}
function isRegularFile(entry) {
  return entry?.type === REGULAR_FILE_TYPE;
}
function keepsBaseEntry({ red, fork, base, head }) {
  return sameEntry(red, fork) && !sameEntry(fork, base) && sameEntry(head, base);
}
function isMergeCandidate({ red, fork, base, head }) {
  if (!isRegularFile(red) || !isRegularFile(fork) || !isRegularFile(base) || !isRegularFile(head)) {
    return false;
  }
  const sameMode = [fork, base, head].every((entry) => entry.mode === red.mode);
  return sameMode && !sameEntry(red, fork) && !sameEntry(fork, base);
}
async function isCleanMergeOfBase(cwd, file, history, versions) {
  if (!isMergeCandidate(versions)) return ok(false);
  const merged2 = await mergeTree(cwd, {
    ours: history.red,
    base: history.redFork,
    theirs: history.mergedBase
  });
  if (merged2.kind !== "ok") return merged2;
  if (merged2.value.conflicted.includes(file)) return ok(false);
  const entry = await entryOf(cwd, merged2.value.tree, file);
  return entry.kind === "ok" ? ok(sameEntry(entry.value, versions.head)) : entry;
}
async function isInheritedFromBase(cwd, file, history) {
  const versions = await versionsOf(cwd, file, history);
  if (versions.kind !== "ok") return versions;
  if (keepsBaseEntry(versions.value)) return ok(true);
  return isCleanMergeOfBase(cwd, file, history, versions.value);
}
async function ownFrozenChanges(endpoints, isInherited) {
  const inherited = /* @__PURE__ */ new Set();
  for (const file of frozenFiles(endpoints)) {
    const verdict = await isInherited(file);
    if (verdict.kind !== "ok") return verdict;
    if (verdict.value) inherited.add(file);
  }
  return ok(frozenChanges(filterEndpoints(endpoints, (file) => !inherited.has(file))));
}

// tools/scripts/rename-text.ts
var RENAME_TRAILER_KEY = "Rename-only";
var LINE_ADDED = "line added";
var LINE_REMOVED = "line removed";
var FINAL_NEWLINE = "final newline";
var ARROW = "->";
var IDENTIFIER = Object.freeze(/^[A-Za-z_$][\w$]*$/u);
var NO_TOKEN = "";
var REGEX_PREFIX_WORDS = /* @__PURE__ */ new Set([
  "await",
  "case",
  "delete",
  "do",
  "else",
  "in",
  "instanceof",
  "new",
  "of",
  "return",
  "throw",
  "typeof",
  "void",
  "yield"
]);
function renameOf(text) {
  const parts = text.split(ARROW).map((part) => part.trim());
  const [oldName = NO_TOKEN, newName = NO_TOKEN] = parts;
  const valid = parts.length === 2 && IDENTIFIER.test(oldName) && IDENTIFIER.test(newName) && oldName !== newName;
  return valid ? { oldName, newName } : void 0;
}
var isQuote = (char) => char === "'" || char === '"';
var BACKSLASH = "\\";
var BLOCK_COMMENT_END = "*/";
function markTo(mask, from, to) {
  mask.fill(1, from, Math.min(to, mask.length));
  return to;
}
function endOfQuoted(text, start, quote) {
  let index = start + 1;
  while (index < text.length && text[index] !== "\n") {
    if (text[index] === BACKSLASH) index += 1;
    else if (text[index] === quote) return index + 1;
    index += 1;
  }
  return Math.min(index, text.length);
}
function endOfLine(text, start) {
  const end = text.indexOf("\n", start);
  return end === -1 ? text.length : end;
}
function endOfBlock(text, start) {
  const end = text.indexOf(BLOCK_COMMENT_END, start + 2);
  return end === -1 ? text.length : end + BLOCK_COMMENT_END.length;
}
function endOfRegex(text, start) {
  let index = start + 1;
  let inClass = false;
  while (index < text.length && text[index] !== "\n") {
    const char = text[index] ?? "";
    if (char === "/" && !inClass) return regexFlagsEnd(text, index + 1);
    if (char === BACKSLASH) index += 1;
    if (char === "[") inClass = true;
    if (char === "]" && inClass) inClass = false;
    index += 1;
  }
  return Math.min(index, text.length);
}
function regexFlagsEnd(text, start) {
  let index = start;
  while (/[A-Za-z]/u.test(text[index] ?? "")) index += 1;
  return index;
}
function wordEnd(text, start) {
  let index = start + 1;
  while (/[\w$]/u.test(text[index] ?? "")) index += 1;
  return index;
}
function numberEnd(text, start) {
  let index = start + 1;
  while (/[\w.]/u.test(text[index] ?? "")) index += 1;
  return index;
}
function scanTemplate(text, start, mask) {
  let index = start + 1;
  let opaque = start;
  while (index < text.length) {
    const char = text[index];
    if (char === BACKSLASH) {
      index += 2;
    } else if (char === "`") {
      return markTo(mask, opaque, index + 1);
    } else if (char === "$" && text[index + 1] === "{") {
      markTo(mask, opaque, index + 2);
      index = scanCode(text, index + 2, mask, true);
      opaque = index;
    } else {
      index += 1;
    }
  }
  return markTo(mask, opaque, index);
}
function opaqueEnd(text, index, mask) {
  const char = text[index] ?? "";
  const next = text[index + 1];
  if (isQuote(char)) return markTo(mask, index, endOfQuoted(text, index, char));
  if (char === "`") return scanTemplate(text, index, mask);
  if (char === "/" && next === "/") return markTo(mask, index, endOfLine(text, index));
  if (char === "/" && next === "*") return markTo(mask, index, endOfBlock(text, index));
  return void 0;
}
function skipOpaqueToken(text, state, mask) {
  if (mask[state.index] === 1) {
    return { ...state, index: state.index + 1 };
  }
  if (/\s/u.test(text[state.index] ?? "")) {
    return { ...state, index: state.index + 1 };
  }
  const end = opaqueEnd(text, state.index, mask);
  if (end === void 0) return void 0;
  const char = text[state.index] ?? "";
  const comment = char === "/" && (text[state.index + 1] === "/" || text[state.index + 1] === "*");
  return { ...state, index: end, regexAllowed: comment ? state.regexAllowed : false };
}
function regexEnd(text, state, mask) {
  if (text[state.index] !== "/") return void 0;
  if (state.regexAllowed === true) {
    const end = markTo(mask, state.index, endOfRegex(text, state.index));
    return { ...state, index: end, regexAllowed: false };
  }
  if (state.regexAllowed === void 0) {
    const end = markTo(mask, state.index, endOfLine(text, state.index));
    return { ...state, index: end };
  }
  return { ...state, index: state.index + 1, regexAllowed: true };
}
function wordState(text, state) {
  const char = text[state.index] ?? "";
  if (!/[A-Za-z_$]/u.test(char)) return void 0;
  const end = wordEnd(text, state.index);
  const word = text.slice(state.index, end);
  return { ...state, index: end, regexAllowed: REGEX_PREFIX_WORDS.has(word) };
}
function numberState(text, state) {
  if (!/[0-9]/u.test(text[state.index] ?? "")) return void 0;
  return { ...state, index: numberEnd(text, state.index), regexAllowed: false };
}
function regexStateAfter(char) {
  if ("([{".includes(char)) return true;
  if (")]}".includes(char)) return void 0;
  if (char === ".") return false;
  return ",;:?=+-*%!&|^~<>/".includes(char) ? true : void 0;
}
function depthAfter(char, depth) {
  if (char === "{") return depth + 1;
  return char === "}" ? depth - 1 : depth;
}
function punctuationState(text, state) {
  const char = text[state.index] ?? "";
  const depth = depthAfter(char, state.depth);
  return { ...state, index: state.index + 1, depth, regexAllowed: regexStateAfter(char) };
}
function scanCode(text, from, mask, nested) {
  let state = { index: from, depth: 0, regexAllowed: true };
  while (state.index < text.length) {
    const opaque = skipOpaqueToken(text, state, mask);
    if (opaque !== void 0) {
      state = opaque;
      continue;
    }
    const char = text[state.index] ?? "";
    if (nested && char === "}" && state.depth === 0) return state.index + 1;
    const regex = regexEnd(text, state, mask);
    if (regex !== void 0) {
      state = regex;
      continue;
    }
    const word = wordState(text, state);
    if (word !== void 0) {
      state = word;
      continue;
    }
    const number = numberState(text, state);
    state = number ?? punctuationState(text, state);
  }
  return state.index;
}
function opaqueMask(text) {
  const mask = new Uint8Array(text.length);
  scanCode(text, 0, mask, false);
  return mask;
}
function applyRenames(text, renames) {
  if (renames.length === 0) return text;
  const replacement = new Map(renames.map((rename) => [rename.oldName, rename.newName]));
  const names = [...replacement.keys()].toSorted((left, right) => right.length - left.length).map((name) => name.replaceAll("$", String.raw`\$`));
  const pattern = new RegExp(`(?<![\\w$])(?:${names.join("|")})(?![\\w$])`, "gu");
  const mask = opaqueMask(text);
  return text.replace(
    pattern,
    (name, offset) => mask[offset] === 1 ? name : replacement.get(name) ?? name
  );
}
function linesOf(text) {
  const lines = text.split("\n");
  return lines.at(-1) === "" ? lines.slice(0, -1) : lines;
}
function tokensOf(line) {
  return line.match(/[\w$]+|[^\s\w$]/gu) ?? [];
}
function tokenOf(expected, actual) {
  const known = new Set(tokensOf(expected));
  const found = tokensOf(actual).find((token) => !known.has(token));
  return found ?? (actual.trim() === "" ? LINE_REMOVED : actual.trim());
}
function lengthDifference(want, got) {
  const common = Math.min(want, got);
  if (got > want) return { line: common + 1, token: LINE_ADDED };
  return want > got ? { line: common + 1, token: LINE_REMOVED } : void 0;
}
function firstUnexplained(expected, actual) {
  const want = linesOf(expected);
  const got = linesOf(actual);
  const at = want.findIndex((line, index) => line !== got[index] && index < got.length);
  if (at !== -1) return { line: at + 1, token: tokenOf(want[at] ?? "", got[at] ?? "") };
  const counted = lengthDifference(want.length, got.length);
  if (counted !== void 0 || expected === actual) return counted;
  return { line: got.length, token: FINAL_NEWLINE };
}
function explainChange(before, after, renames) {
  return firstUnexplained(applyRenames(before, renames), after);
}

// tools/scripts/frozen-rename.ts
var RENAME_PASS_NOTICE = "frozen paths changed only by Rename-only trailers";
var RENAME_FAIL_HEADING = "frozen paths changed beyond the Rename-only trailers:";
function parseRenameTrailer(text) {
  const rename = renameOf(text);
  return rename === void 0 ? refuse(
    `invalid ${RENAME_TRAILER_KEY} trailer "${text}": write <old> -> <new> with two different identifiers`
  ) : ok(rename);
}
var shortOf = (sha) => sha.slice(0, SHORT_SHA_LENGTH);
async function trailersOf(cwd, sha) {
  const format = `--format=%(trailers:key=${RENAME_TRAILER_KEY},valueonly,unfold)`;
  const output = await git(cwd, ["show", "-s", format, sha]);
  if (output.kind !== "ok") return output;
  return ok(output.value.split("\n").filter((trailer) => trailer.trim() !== ""));
}
async function stepsOf(cwd, from) {
  const listed = await git(cwd, [
    "rev-list",
    "--reverse",
    "--topo-order",
    "--parents",
    `${from}..HEAD`
  ]);
  if (listed.kind !== "ok") return listed;
  const steps = [];
  for (const line of listed.value.split("\n").filter((entry) => entry !== "")) {
    const [sha = "", ...parents] = line.split(" ");
    const trailers = await trailersOf(cwd, sha);
    if (trailers.kind !== "ok") return trailers;
    steps.push({ sha, parents, trailers: trailers.value.map((trailer) => trailer.trim()) });
  }
  return ok(steps);
}
function clashes(renames, rename) {
  return renames.some(
    (other) => other !== rename && (other.oldName === rename.oldName || other.oldName === rename.newName || other.newName === rename.oldName)
  );
}
function renamesOf(step) {
  const parsed = step.trailers.map((text) => ({ text, outcome: parseRenameTrailer(text) }));
  const short = shortOf(step.sha);
  const refused = parsed.flatMap(
    ({ outcome }) => outcome.kind === "failure" ? [`${outcome.error.message} (${short})`] : []
  );
  if (refused.length > 0) return { renames: [], problems: refused };
  const renames = parsed.flatMap(({ outcome }) => outcome.kind === "ok" ? [outcome.value] : []);
  const clashing = parsed.filter(
    ({ outcome }) => outcome.kind === "ok" && clashes(renames, outcome.value)
  );
  const quoted = clashing.map(({ text }) => `"${text}"`).join(" and ");
  const message = `${quoted} name one token twice or chain: write each name once (${short})`;
  return { renames, problems: clashing.length === 0 ? [] : [message] };
}
async function changedFrozen(cwd, from, to) {
  const endpoints = await readDiffEndpoints(cwd, [from, to]);
  return endpoints.kind === "ok" ? ok(frozenChanges(endpoints.value)) : endpoints;
}
async function textOf(cwd, entry) {
  return git(cwd, ["cat-file", "blob", entry.id]);
}
async function proveFile(cwd, edge, file, renames) {
  const before = await entryOf(cwd, edge.parent, file);
  if (before.kind !== "ok") return before;
  const after = await entryOf(cwd, edge.sha, file);
  if (after.kind !== "ok") return after;
  if (before.value === void 0) return ok(`${file}: file added`);
  if (after.value === void 0) return ok(`${file}: file removed`);
  if (before.value.mode !== after.value.mode) return ok(`${file}: mode changed`);
  const old = await textOf(cwd, before.value);
  if (old.kind !== "ok") return old;
  const now = await textOf(cwd, after.value);
  if (now.kind !== "ok") return now;
  const bad = explainChange(old.value, now.value, renames);
  return ok(bad === void 0 ? void 0 : `${file}:${String(bad.line)}:${bad.token}`);
}
async function proveStep(cwd, step) {
  const [parent] = step.parents;
  const files = parent === void 0 ? ok([]) : await changedFrozen(cwd, parent, step.sha);
  if (files.kind !== "ok") return files;
  const short = shortOf(step.sha);
  const named = renamesOf(step);
  const none = { names: named.renames.length, problems: named.problems, touched: /* @__PURE__ */ new Map() };
  if (files.value.length === 0 || parent === void 0 || named.problems.length > 0) {
    return ok(none);
  }
  if (step.trailers.length === 0) {
    const lines = files.value.map(
      (file) => `${file}: changed without a ${RENAME_TRAILER_KEY} trailer (${short})`
    );
    return ok({ ...none, problems: lines });
  }
  const problems = [];
  for (const file of files.value) {
    const found = await proveFile(cwd, { parent, sha: step.sha }, file, named.renames);
    if (found.kind !== "ok") return found;
    if (found.value !== void 0) problems.push(`${found.value} (${short})`);
  }
  const touched = new Map(files.value.map((file) => [file, [named.renames]]));
  return ok({ ...none, problems, touched });
}
async function equalsParent(cwd, others, file, here) {
  for (const other of others) {
    const there = await entryOf(cwd, other, file);
    if (there.kind !== "ok") return there;
    if (there.value?.id === here.id) return ok(true);
  }
  return ok(false);
}
async function isCleanMerge(cwd, parents, file, here) {
  const [first, second] = parents;
  const fork = await mergeBase(cwd, first, second);
  if (fork.kind !== "ok") return fork;
  const trio = await Promise.all(
    [first, fork.value, second].map(async (rev) => entryOf(cwd, rev, file))
  );
  const onEverySide = trio.every((entry2) => entry2.kind === "ok" && entry2.value !== void 0);
  if (!onEverySide) return ok(false);
  const merged2 = await mergeTree(cwd, { ours: first, base: fork.value, theirs: second });
  if (merged2.kind !== "ok") return merged2;
  if (merged2.value.conflicted.includes(file)) return ok(false);
  const entry = await entryOf(cwd, merged2.value.tree, file);
  return entry.kind === "ok" ? ok(sameEntry(entry.value, here)) : entry;
}
async function mergeExplains(cwd, step, file) {
  const here = await entryOf(cwd, step.sha, file);
  if (here.kind !== "ok") return here;
  if (here.value === void 0) return ok(false);
  const [first = "", ...others] = step.parents;
  const same = await equalsParent(cwd, others, file, here.value);
  if (same.kind !== "ok" || same.value) return same;
  const [second] = others;
  if (second === void 0 || others.length > 1) return ok(false);
  return isCleanMerge(cwd, [first, second], file, here.value);
}
async function proveMerge(cwd, step) {
  const [first] = step.parents;
  if (first === void 0) return ok([]);
  const files = await changedFrozen(cwd, first, step.sha);
  if (files.kind !== "ok") return files;
  const problems = [];
  for (const file of files.value) {
    const explained = await mergeExplains(cwd, step, file);
    if (explained.kind !== "ok") return explained;
    if (!explained.value) problems.push(`${file}: changed by the merge ${shortOf(step.sha)}`);
  }
  return ok(problems);
}
async function chainProblem(cwd, from, file, groups) {
  const start = await entryOf(cwd, from, file);
  if (start.kind !== "ok") return start;
  const end = await entryOf(cwd, "HEAD", file);
  if (end.kind !== "ok") return end;
  if (start.value === void 0 || end.value === void 0) return ok(void 0);
  const old = await textOf(cwd, start.value);
  if (old.kind !== "ok") return old;
  const now = await textOf(cwd, end.value);
  if (now.kind !== "ok") return now;
  let expected = old.value;
  for (const renames of groups) {
    expected = applyRenames(expected, renames);
  }
  const bad = firstUnexplained(expected, now.value);
  return ok(bad === void 0 ? void 0 : `${file}:${String(bad.line)}:${bad.token}`);
}
async function proveChain(cwd, from, touched) {
  const files = await changedFrozen(cwd, from, "HEAD");
  if (files.kind !== "ok") return files;
  const problems = [];
  for (const file of files.value) {
    const found = await chainProblem(cwd, from, file, touched.get(file) ?? []);
    if (found.kind !== "ok") return found;
    if (found.value !== void 0) problems.push(found.value);
  }
  return ok(problems);
}
async function proveAll(cwd, steps) {
  let names = 0;
  const problems = [];
  const touched = /* @__PURE__ */ new Map();
  for (const step of steps) {
    const merged2 = step.parents.length > 1;
    const proof = merged2 ? ok({ names: 0, problems: [], touched: /* @__PURE__ */ new Map() }) : await proveStep(cwd, step);
    if (proof.kind !== "ok") return proof;
    const own = merged2 ? await proveMerge(cwd, step) : ok(proof.value.problems);
    if (own.kind !== "ok") return own;
    names += proof.value.names;
    problems.push(...own.value);
    for (const [file, groups] of proof.value.touched) {
      touched.set(file, [...touched.get(file) ?? [], ...groups]);
    }
  }
  return ok({ names, problems, touched });
}
async function renameRepair(cwd, from) {
  const steps = await stepsOf(cwd, from);
  if (steps.kind !== "ok") return steps;
  const walked = steps.value.filter((step) => step.parents.length < 2);
  if (!walked.some((step) => step.trailers.length > 0)) return ok(void 0);
  const proof = await proveAll(cwd, steps.value);
  if (proof.kind !== "ok") return proof;
  const chain = proof.value.problems.length === 0 ? await proveChain(cwd, from, proof.value.touched) : ok([]);
  if (chain.kind !== "ok") return chain;
  return ok({ names: proof.value.names, problems: [...proof.value.problems, ...chain.value] });
}

// tools/scripts/check-pr-frozen.ts
var RED_SHA_LINE = /^RED-SHA:[ \t]*([0-9a-f]{7,40})[ \t]*\r?$/gimu;
var ENV_BODY = "PR_BODY";
var ENV_DRAFT = "PR_DRAFT";
var ENV_BASE = "BASE_SHA";
var EXIT_PASS = 0;
var EXIT_VIOLATION = 1;
var DRAFT_NOTICE = "draft pull request without RED-SHA: frozen paths are not locked yet";
var NOT_NEEDED_NOTICE = "no frozen path changed; no RED-SHA needed";
var NEEDS_BASELINE = "a ready pull request that changes frozen paths needs a RED-SHA line from RED review";
function readBaseline(body) {
  const shas = new Set(
    Array.from(body.matchAll(RED_SHA_LINE), (match) => String(match[1]).toLowerCase())
  );
  if (shas.size > 1) {
    return refuse(
      `the pull request body holds different RED-SHA lines (${[...shas].join(", ")}); RED review keeps one`
    );
  }
  const [sha] = shas;
  return ok(sha);
}
function report(heading, files) {
  console.log(heading);
  for (const file of [...files].toSorted()) {
    console.log(file);
  }
  return EXIT_VIOLATION;
}
function pass(notice) {
  console.log(notice);
  return EXIT_PASS;
}
async function checkWithoutBaseline(cwd, baseSha, isDraft) {
  if (isDraft) return ok(pass(DRAFT_NOTICE));
  const endpoints = await readDiffEndpoints(cwd, [`${baseSha}...HEAD`]);
  if (endpoints.kind !== "ok") return endpoints;
  const prFrozen = frozenChanges(endpoints.value);
  if (prFrozen.length === 0) return ok(pass(NOT_NEEDED_NOTICE));
  return checkRenameRepair(cwd, baseSha, prFrozen);
}
async function checkRenameRepair(cwd, baseSha, prFrozen) {
  const from = await mergeBase(cwd, baseSha, "HEAD");
  if (from.kind !== "ok") return from;
  const verdict = await renameRepair(cwd, from.value);
  if (verdict.kind !== "ok") return verdict;
  if (verdict.value === void 0) return ok(report(NEEDS_BASELINE, prFrozen));
  const { names, problems } = verdict.value;
  return ok(
    problems.length === 0 ? pass(`${RENAME_PASS_NOTICE} (${String(names)} names)`) : report(RENAME_FAIL_HEADING, problems)
  );
}
async function verifyBaseline(cwd, redSha, baseSha) {
  const known = await knowsCommit(cwd, redSha);
  if (known.kind !== "ok") return known;
  if (!known.value) return ok({ code: EXIT_ERROR, message: `unknown commit ${redSha}` });
  const inHead = await isAncestor(cwd, redSha, "HEAD");
  if (inHead.kind !== "ok") return inHead;
  if (!inHead.value) {
    const message2 = `RED-SHA ${redSha} is not in the history of the pull request head`;
    return ok({ code: EXIT_VIOLATION, message: message2 });
  }
  const inBase = await isAncestor(cwd, redSha, baseSha);
  if (inBase.kind !== "ok") return inBase;
  if (!inBase.value) return ok(void 0);
  const message = `RED-SHA ${redSha} is in the history of the base branch; it must name the RED commit of this pull request`;
  return ok({ code: EXIT_VIOLATION, message });
}
async function checkAgainstBaseline(cwd, redSha, baseSha) {
  const refusal = await verifyBaseline(cwd, redSha, baseSha);
  if (refusal.kind !== "ok") return refusal;
  if (refusal.value !== void 0) {
    console.log(refusal.value.message);
    return ok(refusal.value.code);
  }
  const history = await historyOf(cwd, redSha, baseSha);
  if (history.kind !== "ok") return history;
  const endpoints = await readDiffEndpoints(cwd, [redSha, "HEAD"]);
  if (endpoints.kind !== "ok") return endpoints;
  const violations = await ownFrozenChanges(
    endpoints.value,
    async (file) => isInheritedFromBase(cwd, file, history.value)
  );
  if (violations.kind !== "ok") return violations;
  const short = redSha.slice(0, SHORT_SHA_LENGTH);
  return ok(
    violations.value.length === 0 ? pass(`frozen paths unchanged since ${short}`) : report(`frozen paths changed since ${short}:`, violations.value)
  );
}
async function gate(env, cwd) {
  const baseSha = env[ENV_BASE];
  if (baseSha === void 0 || baseSha === "") {
    return refuse(`${ENV_BASE} is missing; usage: set ${ENV_BODY}, ${ENV_DRAFT} and ${ENV_BASE}`);
  }
  const redSha = readBaseline(env[ENV_BODY] ?? "");
  if (redSha.kind !== "ok") return redSha;
  return redSha.value === void 0 ? checkWithoutBaseline(cwd, baseSha, env[ENV_DRAFT] === "true") : checkAgainstBaseline(cwd, redSha.value, baseSha);
}
async function main(env, cwd) {
  const outcome = await gate(env, cwd);
  if (outcome.kind === "ok") return outcome.value;
  console.error(outcomeMessage(outcome));
  return EXIT_ERROR;
}
var code = await runAsEntry(
  argv[1],
  import.meta.filename,
  async () => main(process.env, process.cwd())
);
if (code !== void 0) process.exitCode = code;
export {
  main
};
