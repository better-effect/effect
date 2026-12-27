// packages/cli/src/check/effect-deny.ts
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import process3 from "node:process";

// packages/kernel/src/named-error.ts
function defaultMessage(name, preset, target, fields) {
  return preset !== void 0 && target === preset.owner() ? preset.build(fields) : name;
}
function namedBase(name, preset) {
  class NamedBase extends Error {
    constructor(fields = {}) {
      const own = Reflect.get(fields, "message");
      super(typeof own === "string" ? own : defaultMessage(name, preset, new.target, fields));
      for (const key of Reflect.ownKeys(fields)) {
        if (!Object.prototype.propertyIsEnumerable.call(fields, key)) continue;
        if (key === "name") continue;
        const value = Reflect.get(fields, key);
        Object.defineProperty(this, key, {
          value,
          enumerable: true,
          writable: false,
          configurable: false
        });
      }
    }
    toJSON() {
      const wire = { name };
      for (const key of Object.keys(this)) wire[key] = Reflect.get(this, key);
      return wire;
    }
  }
  Object.defineProperty(NamedBase.prototype, "name", {
    value: name,
    enumerable: false,
    writable: false,
    configurable: true
  });
  return NamedBase;
}
function NamedError(name) {
  return namedBase(name, void 0);
}
var TimeoutBase = Object.freeze(
  namedBase("TimeoutLimitError", {
    owner: () => TimeoutLimitError,
    build: (fields) => `timed out after ${String(Reflect.get(fields, "ms"))} ms`
  })
);
var TimeoutLimitError = class extends TimeoutBase {
};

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

// packages/kernel/src/settle-sync.ts
function settleSync(call) {
  try {
    return ok(call());
  } catch (error) {
    return { kind: "defect", defect: error };
  }
}

// packages/kernel/src/guards.ts
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isArray(value) {
  return Array.isArray(value);
}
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

// packages/cli/src/airlocks/process.ts
import process2 from "node:process";

// packages/cli/src/process-info.ts
import process from "node:process";
var ProcessError = class extends NamedError("ProcessError") {
};
function processError(operation, thrown) {
  return new ProcessError({ message: `${operation} failed: ${errorMessage(thrown)}`, operation });
}
function entryPath() {
  return process.argv[1];
}

// packages/cli/src/airlocks/process.ts
function workingDirectory() {
  return airlockSync(
    () => process2.cwd(),
    (thrown) => processError("cwd", thrown)
  );
}

// packages/cli/src/exit-codes.ts
var ExitCode = Object.freeze({
  OK: 0,
  FINDINGS: 1,
  USAGE: 2,
  TYPE_ERRORS: 3,
  TESTS_DIFFER: 4,
  NOT_REPRODUCIBLE: 6,
  INTERNAL: 7
});
var EXIT_PRIORITY = Object.freeze([
  ExitCode.INTERNAL,
  ExitCode.USAGE,
  ExitCode.NOT_REPRODUCIBLE,
  ExitCode.TYPE_ERRORS,
  ExitCode.FINDINGS,
  ExitCode.TESTS_DIFFER,
  ExitCode.OK
]);

// packages/cli/src/check/expiring-allow-list.ts
var DATE_SHAPE = Object.freeze(/^\d{4}-\d{2}-\d{2}$/);
var at = ({ source, index }) => `${source}: entry ${String(index)}`;
function textField(entry, field) {
  const value = entry[field];
  return typeof value === "string" && value !== "" ? value : void 0;
}
function textError(entry, field, place) {
  if (textField(entry, field) !== void 0) return [];
  return [`${at(place)}: "${field}" must be a non-empty string`];
}
function isCalendarDate(text) {
  const time = Date.parse(`${text}T00:00:00.000Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === text;
}
function untilError(value, place) {
  if (typeof value !== "string" || !DATE_SHAPE.test(value)) {
    const got = value === void 0 ? "nothing" : JSON.stringify(value);
    return [`${at(place)}: "until" must be a date YYYY-MM-DD, got ${got}`];
  }
  if (isCalendarDate(value)) return [];
  return [`${at(place)}: "until" is not a calendar date: ${JSON.stringify(value)}`];
}
function entryErrors(entry, place) {
  return [
    ...textError(entry, "name", place),
    ...untilError(entry["until"], place),
    ...textError(entry, "reason", place)
  ];
}
function addEntry(value, place, tally) {
  if (!isRecord(value)) {
    tally.errors.push(`${at(place)} is not an object`);
    return;
  }
  const name = textField(value, "name");
  const first = name === void 0 ? void 0 : tally.listed.get(name);
  if (name !== void 0 && first !== void 0) {
    tally.errors.push(`${at(place)}: "name" ${name} is already listed in entry ${String(first)}`);
  } else if (name !== void 0) {
    tally.listed.set(name, place.index);
  }
  tally.errors.push(...entryErrors(value, place));
  tally.entries.push({
    name: name ?? "",
    until: textField(value, "until") ?? "",
    reason: textField(value, "reason") ?? ""
  });
}
var rejected = (errors) => ({ entries: [], errors });
function parseAllowList(text, source) {
  const parsed = settleSync(() => JSON.parse(text));
  if (parsed.kind !== "ok") return rejected([`${source}: not valid JSON`]);
  const list = parsed.value;
  if (!isArray(list)) return rejected([`${source}: the top level must be a JSON array`]);
  const tally = { entries: [], errors: [], listed: /* @__PURE__ */ new Map() };
  for (const [index, value] of list.entries()) addEntry(value, { source, index }, tally);
  if (tally.errors.length > 0) return rejected(tally.errors);
  return { entries: tally.entries, errors: [] };
}
function snapshotEntry(entries, index) {
  const read = settleSync(() => {
    const entry = entries[index];
    if (entry === void 0) return void 0;
    const { name, until, reason } = entry;
    return { name, until, reason };
  });
  return read.kind === "ok" ? read.value : void 0;
}
function snapshotEntries(entries) {
  const length = settleSync(() => entries.length);
  if (length.kind !== "ok") return [];
  const found = [];
  for (let index = 0; index < length.value; index += 1) {
    const entry = snapshotEntry(entries, index);
    if (entry !== void 0) found.push(entry);
  }
  return found;
}
function allowListVerdict(name, entries, today) {
  const entry = snapshotEntries(entries).find((candidate) => candidate.name === name);
  if (entry === void 0) return { kind: "not-listed" };
  return { kind: today <= entry.until ? "warning" : "error", entry };
}
function utcDate(now) {
  return now.toISOString().slice(0, 10);
}

// packages/cli/src/check/lockfile-yaml.ts
var unquote = (text) => {
  const quote = text.charAt(0);
  return (quote === "'" || quote === '"') && text.endsWith(quote) && text.length >= 2 ? text.slice(1, -1) : text;
};
function splitMapping(text) {
  const quote = text.charAt(0);
  let end = -1;
  if (quote === "'" || quote === '"') {
    const close = text.indexOf(quote, 1);
    if (close > 0 && text.charAt(close + 1) === ":") end = close + 1;
  } else {
    const match = /:(\s|$)/.exec(text);
    if (match !== null) end = match.index;
  }
  if (end < 0) return void 0;
  return { key: unquote(text.slice(0, end)), value: unquote(text.slice(end + 1).trim()) };
}
function parseYaml(text) {
  const roots = [];
  const stack = [];
  for (const raw of text.split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    const mapping = splitMapping(trimmed);
    if (mapping === void 0) continue;
    const indent = raw.length - raw.trimStart().length;
    while (stack.length > 0 && (stack.at(-1)?.indent ?? -1) >= indent) stack.pop();
    const node = { ...mapping, children: [] };
    const top = stack.at(-1);
    if (top === void 0) roots.push(node);
    else top.node.children.push(node);
    stack.push({ indent, node });
  }
  return roots;
}
var child = (node, key) => node?.children.find((entry) => entry.key === key);

// packages/cli/src/check/package-json.ts
var DEPENDENCY_FIELDS = Object.freeze([
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
  "overrides",
  "resolutions"
]);
function isEffectPackage(name) {
  return name === "effect" || name.startsWith("@effect/");
}

// packages/cli/src/check/lockfile.ts
var LOCKFILES = Object.freeze([
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock"
]);
var label = (node) => `${node.name}@${node.version}`;
function parentMap(graph) {
  const parent = /* @__PURE__ */ new Map();
  const queue = [];
  const reach = (id, from) => {
    if (!graph.nodes.has(id) || parent.has(id)) return;
    parent.set(id, from);
    queue.push(id);
  };
  for (const root of graph.roots) reach(root, void 0);
  for (const id of queue) {
    for (const dependency of graph.nodes.get(id)?.children ?? []) reach(dependency, id);
  }
  return parent;
}
function chainTo(graph, parent, id) {
  const parts = [];
  let current = id;
  while (current !== void 0) {
    const at2 = graph.nodes.get(current);
    if (at2 !== void 0) parts.unshift(label(at2));
    current = parent.get(current);
  }
  return parts;
}
function uniqueByChain(items) {
  const found = new Map(items.map((item) => [item.chain, item]));
  return [...found.keys()].toSorted().flatMap((chain) => found.get(chain) ?? []);
}
function effectChains(graph) {
  const parent = parentMap(graph);
  const items = [];
  for (const [id, node] of graph.nodes) {
    if (!isEffectPackage(node.name)) continue;
    const parts = chainTo(graph, parent, id);
    items.push({ name: node.name, chain: parts.length > 0 ? parts.join(" > ") : label(node) });
  }
  return uniqueByChain(items);
}
var DEP_SECTIONS = Object.freeze([
  "dependencies",
  "devDependencies",
  "optionalDependencies"
]);
var PNPM_V5_NAME = Object.freeze(/^\/(?:@[^/@]+\/)?[^/@]+(?=\/)/);
var PNPM_V5_VERSION = Object.freeze(/^[^/_(]/);
function pnpmId(key) {
  const name = PNPM_V5_NAME.exec(key)?.[0];
  if (name === void 0) return key.startsWith("/") ? key.slice(1) : key;
  const version = key.slice(name.length + 1);
  return PNPM_V5_VERSION.test(version) ? `${name.slice(1)}@${version}` : name.slice(1);
}
var PNPM_NODE_VERSION = Object.freeze(/^(?:\d+\.\d+\.\d+[^_(]*|[^(]*)/);
function nodeOf(id, children) {
  const at2 = id.indexOf("@", 1);
  const name = at2 > 0 ? id.slice(0, at2) : id;
  const rest = at2 > 0 ? id.slice(at2 + 1) : "";
  return { name, version: PNPM_NODE_VERSION.exec(rest)?.[0] ?? "", children };
}
var PNPM_ALIAS = Object.freeze(/^(?!\d+\.\d+\.\d+)[^:(]+@/);
function pnpmEdgeId(name, version) {
  if (version.startsWith("/")) return pnpmId(version);
  return PNPM_ALIAS.test(version) ? version : `${name}@${version}`;
}
function pnpmDeps(block) {
  const ids = [];
  for (const section of DEP_SECTIONS) {
    for (const dep of child(block, section)?.children ?? []) {
      const version = child(dep, "version")?.value ?? dep.value;
      ids.push(pnpmEdgeId(dep.key, version));
    }
  }
  return ids;
}
var isDocumentMarker = (line) => line.trimEnd() === "---";
function pnpmDocuments(text) {
  const documents = [[]];
  for (const line of text.split(/\r?\n/)) {
    if (isDocumentMarker(line)) documents.push([]);
    else documents.at(-1)?.push(line);
  }
  return documents.filter((lines) => lines.some((line) => line.trim() !== "" && !line.trim().startsWith("#"))).map((lines) => lines.join("\n"));
}
function pnpmGraph(text) {
  const tree = parseYaml(text);
  const top = (key) => tree.find((node) => node.key === key);
  const nodes = /* @__PURE__ */ new Map();
  for (const sectionName of ["packages", "snapshots"]) {
    for (const entry of top(sectionName)?.children ?? []) {
      const id = pnpmId(entry.key);
      const children = pnpmDeps(entry);
      const known = nodes.get(id);
      if (known === void 0 || children.length > 0) nodes.set(id, nodeOf(id, children));
    }
  }
  const roots = [...pnpmDeps({ key: "", value: "", children: [...tree] })];
  for (const importer of top("importers")?.children ?? []) roots.push(...pnpmDeps(importer));
  return { nodes, roots };
}
var MODULES = "node_modules/";
function npmDepNames(entry) {
  if (!isRecord(entry)) return [];
  const names = [];
  for (const field of [...DEP_SECTIONS, "peerDependencies"]) {
    const deps = entry[field];
    if (isRecord(deps)) names.push(...Object.keys(deps));
  }
  return names;
}
function npmEntryName(path2, entry) {
  const declared = isRecord(entry) ? entry["name"] : void 0;
  if (typeof declared === "string" && declared !== "") return declared;
  return path2.slice(path2.lastIndexOf(MODULES) + MODULES.length);
}
var NPM_ALIAS = "npm:";
function npmV1Alias(key, entry) {
  const version = isRecord(entry) && typeof entry["version"] === "string" ? entry["version"] : "";
  if (!version.startsWith(NPM_ALIAS)) return { name: key, version };
  const target = version.slice(NPM_ALIAS.length);
  const at2 = target.lastIndexOf("@");
  if (at2 <= 0) return { name: target, version: "" };
  return { name: target.slice(0, at2), version: target.slice(at2 + 1) };
}
function npmResolve(packages, from, name) {
  let base = from;
  for (; ; ) {
    const candidate = `${base === "" ? "" : `${base}/`}${MODULES}${name}`;
    if (candidate in packages) return candidate;
    const cut = base.lastIndexOf(`/${MODULES}`);
    if (base === "" || cut < 0 && !base.startsWith(MODULES)) return `${MODULES}${name}`;
    base = cut < 0 ? "" : base.slice(0, cut);
  }
}
function npmGraph(lock) {
  const nodes = /* @__PURE__ */ new Map();
  const packages = lock["packages"];
  if (isRecord(packages)) {
    for (const [path2, entry] of Object.entries(packages)) {
      if (path2 === "") continue;
      const version = isRecord(entry) && typeof entry["version"] === "string" ? entry["version"] : "";
      nodes.set(path2, {
        name: npmEntryName(path2, entry),
        version,
        children: npmDepNames(entry).map((dep) => npmResolve(packages, path2, dep))
      });
    }
    return { nodes, roots: npmDepNames(packages[""]).map((dep) => npmResolve(packages, "", dep)) };
  }
  const walk = (deps, prefix, ids) => {
    if (!isRecord(deps)) return;
    for (const [name, entry] of Object.entries(deps)) {
      const id = `${prefix}/${name}`;
      const inner = [];
      if (isRecord(entry)) walk(entry["dependencies"], id, inner);
      nodes.set(id, { ...npmV1Alias(name, entry), children: inner });
      ids.push(id);
    }
  };
  const roots = [];
  walk(lock["dependencies"], "", roots);
  return { nodes, roots };
}
function yarnToken(text) {
  const quote = text.charAt(0);
  if (quote === '"' || quote === "'") {
    const close = text.indexOf(quote, 1);
    if (close > 0) return { token: text.slice(1, close), rest: text.slice(close + 1) };
  }
  const match = /^[^\s:]+/.exec(text);
  const token = match?.[0] ?? text;
  return { token, rest: text.slice(token.length) };
}
var yarnValue = (rest) => unquote(rest.replace(/^:?\s*/, "").trim());
var isDepsHeader = (token, rest) => (token === "dependencies" || token === "optionalDependencies") && rest.trim() === ":";
function yarnDescriptors(header) {
  return header.replace(/:$/, "").split(",").map((part) => part.trim().replace(/^["']/, "").replace(/["']$/, ""));
}
var YARN_ALIAS = Object.freeze(/^@?[^@]+@npm:(@?[^@]+)@/);
function yarnBlockName(descriptor) {
  const alias = YARN_ALIAS.exec(descriptor)?.[1];
  if (alias !== void 0) return alias;
  const at2 = descriptor.indexOf("@", 1);
  return at2 > 0 ? descriptor.slice(0, at2) : descriptor;
}
function parseYarnBlocks(text) {
  const blocks = [];
  let current;
  let inDeps = false;
  let optional = false;
  for (const raw of text.split(/\r?\n/)) {
    if (raw.trim() === "" || raw.trimStart().startsWith("#")) continue;
    const indent = raw.length - raw.trimStart().length;
    const body = raw.trim();
    if (indent === 0) {
      current = { descriptors: yarnDescriptors(body), version: "", deps: [] };
      blocks.push(current);
      inDeps = false;
      continue;
    }
    if (current === void 0) continue;
    const { token, rest } = yarnToken(body);
    if (indent === 2) {
      inDeps = isDepsHeader(token, rest);
      optional = token === "optionalDependencies";
      if (token === "version") current.version = yarnValue(rest);
    } else if (inDeps && indent >= 4) {
      current.deps.push({ name: token, range: yarnValue(rest), optional });
    }
  }
  return blocks;
}
var yarnDepTarget = (byDescriptor, dep) => byDescriptor.get(`${dep.name}@${dep.range}`) ?? byDescriptor.get(`${dep.name}@npm:${dep.range}`);
function yarnGraph(text) {
  const blocks = parseYarnBlocks(text);
  const byDescriptor = /* @__PURE__ */ new Map();
  const nodes = /* @__PURE__ */ new Map();
  const idOf = (block) => block.descriptors[0] ?? "";
  for (const block of blocks)
    for (const descriptor of block.descriptors) byDescriptor.set(descriptor, idOf(block));
  const referenced = /* @__PURE__ */ new Set();
  for (const block of blocks) {
    const first = idOf(block);
    const children = [];
    for (const dep of block.deps) {
      const target = yarnDepTarget(byDescriptor, dep);
      if (target === void 0) continue;
      children.push(target);
      referenced.add(target);
    }
    nodes.set(first, {
      name: yarnBlockName(first),
      version: block.version,
      children
    });
  }
  return { nodes, roots: [...nodes.keys()].filter((id) => !referenced.has(id)) };
}
function effectChainItems(file, text) {
  if (file.endsWith(".json")) {
    const parsed = JSON.parse(text);
    return isRecord(parsed) ? effectChains(npmGraph(parsed)) : [];
  }
  if (file.endsWith(".lock")) return effectChains(yarnGraph(text));
  const items = pnpmDocuments(text).flatMap((document) => effectChains(pnpmGraph(document)));
  return uniqueByChain(items);
}

// packages/cli/src/check/lockfile-checks.ts
var OPTIONAL_DEPENDENCIES = "optionalDependencies";
function firstProblem(items, check) {
  let index = 0;
  for (const item of items) {
    const problem = check(item, index);
    if (problem !== void 0) return problem;
    index += 1;
  }
  return void 0;
}
var indentOf = (line) => line.length - line.trimStart().length;
function onContent(raw, line, check) {
  const body = raw.trim();
  if (body === "" || body.startsWith("#")) return void 0;
  const indent = indentOf(raw);
  if (raw.slice(0, indent).includes("	")) return `line ${String(line)} is indented with a tab`;
  return check(body, indent);
}

// packages/cli/src/check/lockfile-reader-pnpm.ts
var PNPM_BOOT_SECTIONS = Object.freeze([
  "configDependencies",
  "packageManagerDependencies"
]);
var PNPM_ENTRY_MAPS = Object.freeze(["packages", "snapshots"]);
var PNPM_MAJORS = Object.freeze(["5", "6", "9"]);
var PNPM_BLOCK_HEADER = Object.freeze(/: [|>][1-9+-]{0,2}$/);
var isListItem = (text) => text === "-" || text.startsWith("- ");
function pnpmMapping(scope, raw, line) {
  const mapping = splitMapping(raw.trim());
  if (mapping === void 0) return `line ${String(line)} is not a YAML mapping: ${raw.trim()}`;
  const parent = scope.open.at(-1);
  if (parent !== void 0 && parent.value !== "") {
    return `line ${String(line)} is indented under ${parent.path.join(" > ")}, which has a value`;
  }
  const path2 = [...parent?.path ?? [], mapping.key];
  const siblings = parent?.keys ?? scope.keys;
  if (siblings.has(mapping.key)) return `line ${String(line)}: duplicate key ${path2.join(" > ")}`;
  siblings.add(mapping.key);
  const block = PNPM_BLOCK_HEADER.test(raw.trimEnd());
  const indent = indentOf(raw);
  const found = { line, indent, path: path2, value: mapping.value, block, keys: /* @__PURE__ */ new Set() };
  const added = { ...found, children: [] };
  parent?.children.push(added);
  scope.open.push(added);
  return added;
}
function pnpmListProblem(scope, line) {
  const path2 = scope.open.at(-1)?.path ?? [];
  if (path2.length > 0 && !isPnpmMap(path2)) return void 0;
  const under = path2.length > 0 ? path2.join(" > ") : "the top level";
  return `line ${String(line)}: a list item under ${under}`;
}
var isBlockText = (scope, raw) => scope.textBelow !== void 0 && (raw.trim() === "" || indentOf(raw) > scope.textBelow);
var pnpmContent = (scope, raw, line) => onContent(raw, line, (body, indent) => {
  while (scope.open.some((open) => open.indent >= indent)) scope.open.pop();
  return isListItem(body) ? pnpmListProblem(scope, line) : pnpmMapping(scope, raw, line);
});
function pnpmLine(scope, raw, line) {
  if (isBlockText(scope, raw)) return void 0;
  scope.textBelow = void 0;
  if (!isDocumentMarker(raw)) return pnpmContent(scope, raw, line);
  Object.assign(scope, { open: [], keys: /* @__PURE__ */ new Set() });
  return void 0;
}
function pnpmLines(text) {
  const lines = [];
  const scope = { open: [], keys: /* @__PURE__ */ new Set(), textBelow: void 0 };
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const found = pnpmLine(scope, raw, index + 1);
    if (typeof found === "string") return found;
    if (found === void 0) continue;
    lines.push(found);
    if (found.block) scope.textBelow = found.indent;
  }
  return lines;
}
var isSection = (key, importer) => key !== void 0 && (DEP_SECTIONS.includes(key) || importer && PNPM_BOOT_SECTIONS.includes(key));
function isPnpmSection(path2) {
  const [map, , section] = path2;
  if (path2.length === 1) return isSection(map, false);
  if (path2.length !== 3) return false;
  if (map === "importers") return isSection(section, true);
  return PNPM_ENTRY_MAPS.includes(map ?? "") && isSection(section, false);
}
function isPnpmMap(path2) {
  const [map = ""] = path2;
  const grouping = map === "importers" || PNPM_ENTRY_MAPS.includes(map);
  return grouping && path2.length <= 2 || isPnpmSection(path2);
}
var isScalar = (line) => !line.block && line.value !== "" && line.value !== "{}";
function pnpmDependencyProblem(entry) {
  const [map = ""] = entry.path;
  const nested = PNPM_ENTRY_MAPS.includes(map) ? void 0 : entry.children.find((line) => line.path.at(-1) === "version");
  if (isScalar(nested ?? entry)) return void 0;
  return `line ${String(entry.line)}: ${entry.path.join(" > ")} has no version`;
}
var isNotMap = ({ path: path2, value, block }) => isPnpmMap(path2) && (block || value !== "" && value !== "{}");
function pnpmShapeProblem(entry) {
  const { path: path2, line } = entry;
  const [map = "", key = ""] = path2;
  if (isNotMap(entry)) {
    return `line ${String(line)}: ${path2.join(" > ")} is not a map`;
  }
  const isPackage = path2.length === 2 && PNPM_ENTRY_MAPS.includes(map);
  if (isPackage && nodeOf(pnpmId(key), []).version === "") {
    return `line ${String(line)}: package key ${key} has no version`;
  }
  return isPnpmSection(path2.slice(0, -1)) ? pnpmDependencyProblem(entry) : void 0;
}
function pnpmVersionProblem(document, index) {
  const at2 = `document ${String(index + 1)}`;
  const version = parseYaml(document).find((node) => node.key === "lockfileVersion")?.value;
  if (version === void 0) return `${at2} has no top-level lockfileVersion`;
  if (PNPM_MAJORS.includes(version.split(".")[0] ?? "")) return void 0;
  return `${at2}: lockfileVersion ${version} is not supported (5.x, 6.x or 9.x)`;
}
function pnpmProblem(text) {
  const documents = pnpmDocuments(text);
  if (documents.length === 0) return "the file has no YAML document";
  const unsupported = firstProblem(documents, pnpmVersionProblem);
  if (unsupported !== void 0) return unsupported;
  const lines = pnpmLines(text);
  return typeof lines === "string" ? lines : firstProblem(lines, pnpmShapeProblem);
}
function pnpmSources(tree) {
  const required = DEP_SECTIONS.filter((section) => section !== OPTIONAL_DEPENDENCIES);
  const under = (map, sections) => (tree.find((node) => node.key === map)?.children ?? []).map((block) => ({
    from: `${map} > ${block.key}`,
    block,
    sections
  }));
  const top = { key: "", value: "", children: [...tree] };
  return [
    { from: "the top level", block: top, sections: required },
    ...under("importers", [...required, ...PNPM_BOOT_SECTIONS]),
    ...PNPM_ENTRY_MAPS.flatMap((map) => under(map, required))
  ];
}
function pnpmDocumentGap(document, index) {
  const { nodes } = pnpmGraph(document);
  return firstProblem(pnpmSources(parseYaml(document)), ({ from, block, sections }) => {
    const edges = sections.flatMap((section) => child(block, section)?.children ?? []);
    return firstProblem(edges, (dependency) => {
      const version = child(dependency, "version")?.value ?? dependency.value;
      const id = pnpmEdgeId(dependency.key, version);
      if (version.startsWith("link:") || nodes.has(id)) return void 0;
      return `document ${String(index + 1)}: ${from} depends on ${id}, which has no entry in packages or snapshots`;
    });
  });
}
var pnpmGapProblem = (text) => firstProblem(pnpmDocuments(text), pnpmDocumentGap);

// packages/cli/src/check/lockfile-reader-yarn.ts
var YARN_METADATA_VERSIONS = Object.freeze(["4", "5", "6", "7", "8"]);
var YARN_CLASSIC_HEADER = "# yarn lockfile v1";
var YARN_METADATA = "__metadata";
var YARN_INDENTS = Object.freeze([0, 2, 4, 6]);
var isYarnDependencies = (key) => key === "dependencies" || key === OPTIONAL_DEPENDENCIES;
function hasYarnValue(rest, classic) {
  const separated = classic ? /^\s/.test(rest) : /^:\s/.test(rest);
  const value = rest.replace(/^:?\s*/, "").trim();
  return separated && value !== "" && value !== '""' && value !== "''";
}
function yarnHeaderProblem(scope, body, line) {
  if (!body.endsWith(":")) return `line ${String(line)} is not a block header: ${body}`;
  Object.assign(scope, { block: true, key: void 0, section: false, sub: false });
  const descriptors = yarnDescriptors(body);
  if (descriptors[0] === YARN_METADATA) return void 0;
  const bare = descriptors.find((descriptor) => !descriptor.includes("@", 1));
  return bare === void 0 ? void 0 : `block ${bare} is not a package descriptor (name@range)`;
}
function yarnKeyProblem(scope, body, line) {
  const { token, rest } = yarnToken(body);
  const section = rest.trim() === ":";
  Object.assign(scope, { key: token, section, sub: false });
  if (section) return void 0;
  if (isYarnDependencies(token)) return `line ${String(line)}: ${token} is not a section`;
  return hasYarnValue(rest, scope.classic) ? void 0 : `line ${String(line)} is not a field: ${body}`;
}
function yarnEntryProblem(scope, body, line) {
  const { key } = scope;
  if (key === void 0) return `line ${String(line)} has unexpected indentation`;
  if (!scope.section) {
    return `line ${String(line)} is indented under ${key}, which is not a section`;
  }
  const { token, rest } = yarnToken(body);
  const entry = token !== "" && hasYarnValue(rest, scope.classic);
  if (isYarnDependencies(key)) {
    return entry ? void 0 : `line ${String(line)} is not a dependency entry: ${body}`;
  }
  scope.sub = rest.trim() === ":";
  return entry || scope.sub ? void 0 : `line ${String(line)} is not a field: ${body}`;
}
function yarnIndentProblem(scope, body, indent, line) {
  if (!YARN_INDENTS.includes(indent)) return `line ${String(line)} has unexpected indentation`;
  if (indent === 0) return yarnHeaderProblem(scope, body, line);
  if (!scope.block) return `line ${String(line)} is indented but belongs to no block`;
  if (indent === 2) return yarnKeyProblem(scope, body, line);
  if (indent === 4) return yarnEntryProblem(scope, body, line);
  return scope.sub ? void 0 : `line ${String(line)} has unexpected indentation`;
}
var yarnLineProblem = (scope, raw, line) => onContent(raw, line, (body, indent) => yarnIndentProblem(scope, body, indent, line));
function yarnMetadataProblem(text) {
  const metadata = parseYarnBlocks(text).find((block) => block.descriptors[0] === YARN_METADATA);
  if (metadata === void 0) return "neither a yarn v1 header nor __metadata";
  if (metadata.version === "") return "__metadata has no version";
  if (YARN_METADATA_VERSIONS.includes(metadata.version)) return void 0;
  return `__metadata version ${metadata.version} is not supported (4 to 8)`;
}
function yarnProblem(text) {
  const lines = text.split(/\r?\n/);
  const classic = lines.some((line) => line.trim() === YARN_CLASSIC_HEADER);
  const unsupported = classic ? void 0 : yarnMetadataProblem(text);
  if (unsupported !== void 0) return unsupported;
  const scope = { classic, block: false, key: void 0, section: false, sub: false };
  const problem = firstProblem(lines, (raw, index) => yarnLineProblem(scope, raw, index + 1));
  if (problem !== void 0) return problem;
  return firstProblem(parseYarnBlocks(text), ({ descriptors, version }) => {
    const [first = ""] = descriptors;
    return first === YARN_METADATA || version !== "" ? void 0 : `block ${first} has no version`;
  });
}
function yarnGapProblem(text) {
  const blocks = parseYarnBlocks(text);
  const byDescriptor = new Map(
    blocks.flatMap(
      ({ descriptors }) => descriptors.map((descriptor) => [descriptor, descriptors[0] ?? ""])
    )
  );
  return firstProblem(blocks, ({ descriptors, deps }) => {
    const gap = deps.find((dep) => !dep.optional && yarnDepTarget(byDescriptor, dep) === void 0);
    if (gap === void 0) return void 0;
    return `block ${descriptors[0] ?? ""} depends on ${gap.name}@${gap.range}, which no block provides`;
  });
}

// packages/cli/src/check/lockfile-reader.ts
var MAX_NPM_NESTING = 256;
var NPM_VERSIONS = Object.freeze([1, 2, 3]);
function parseJson(text) {
  const parsed = settleSync(() => JSON.parse(text));
  return parsed.kind === "ok" ? { value: parsed.value } : void 0;
}
var npmAt = (path2) => `"packages" entry ${path2 === "" ? '""' : path2}`;
function npmV1EntryProblem(at2, entry) {
  if (!isRecord(entry)) return `"dependencies" entry ${at2} is not an object`;
  if (typeof entry["version"] !== "string") return `"dependencies" entry ${at2} has no version`;
  const nested = entry["dependencies"];
  if (nested === void 0 || isRecord(nested)) return void 0;
  return `"dependencies" entry ${at2}: dependencies is not an object`;
}
function npmV1Problem(lock) {
  if (lock["packages"] !== void 0) {
    return 'lockfileVersion 1 has "packages", which only versions 2 and 3 have';
  }
  const declared = lock["dependencies"];
  const top = declared === void 0 ? {} : declared;
  if (!isRecord(top)) return '"dependencies" is not an object';
  const root = [];
  const open = [{ map: top, path: root }];
  for (const { map, path: path2 } of open) {
    if (path2.length >= MAX_NPM_NESTING) {
      return `"dependencies" nest deeper than ${String(MAX_NPM_NESTING)} levels`;
    }
    for (const [name, entry] of Object.entries(map)) {
      const at2 = [...path2, name];
      const problem = npmV1EntryProblem(at2.join(" > "), entry);
      if (problem !== void 0) return problem;
      const nested = isRecord(entry) ? entry["dependencies"] : void 0;
      if (isRecord(nested)) open.push({ map: nested, path: at2 });
    }
  }
  return void 0;
}
function npmFieldProblem(at2, field, deps) {
  if (deps === void 0) return void 0;
  if (!isRecord(deps)) return `${at2}: ${field} is not an object`;
  const bad = Object.keys(deps).find((name) => typeof deps[name] !== "string");
  return bad === void 0 ? void 0 : `${at2}: ${field} entry ${bad} is not a string`;
}
function npmEntryProblem(path2, entry) {
  const at2 = npmAt(path2);
  if (!isRecord(entry)) return `${at2} is not an object`;
  const installed = path2.includes(MODULES) && entry["link"] !== true;
  if (installed && typeof entry["version"] !== "string") return `${at2} has no version`;
  const name = entry["name"];
  if (name !== void 0 && typeof name !== "string") return `${at2}: name is not a string`;
  return firstProblem(
    [...DEP_SECTIONS, "peerDependencies"],
    (field) => npmFieldProblem(at2, field, entry[field])
  );
}
function npmProblem(text) {
  const parsed = parseJson(text);
  if (parsed === void 0) return "not valid JSON";
  const lock = parsed.value;
  if (!isRecord(lock)) return "the top level is not an object";
  const version = lock["lockfileVersion"];
  if (version === void 0) return "no lockfileVersion";
  if (!NPM_VERSIONS.includes(version)) {
    return `lockfileVersion ${JSON.stringify(version)} is not supported (1, 2 or 3)`;
  }
  if (version === 1) return npmV1Problem(lock);
  const packages = lock["packages"];
  if (packages === void 0) return '"packages" is missing';
  if (!isRecord(packages)) return '"packages" is not an object';
  return firstProblem(Object.entries(packages), ([path2, entry]) => npmEntryProblem(path2, entry));
}
function npmLinkProblem(packages, at2, target) {
  if (typeof target !== "string") return `${at2} is a link without a resolved path`;
  if (!Object.hasOwn(packages, target)) return `${at2} links to ${target}, which has no entry`;
  const entry = packages[target];
  if (!isRecord(entry) || entry["link"] !== true) return void 0;
  return `${at2} links to ${target}, which is itself a link`;
}
function npmEdgeProblem(packages, path2, entry) {
  const fields = path2.includes(MODULES) ? ["dependencies"] : ["dependencies", "devDependencies"];
  const names = fields.flatMap((field) => {
    const deps = entry[field];
    return isRecord(deps) ? Object.keys(deps) : [];
  });
  return firstProblem(names, (name) => {
    const target = npmResolve(packages, path2, name);
    if (Object.hasOwn(packages, target)) return void 0;
    return `${npmAt(path2)} depends on ${name}, which resolves to no entry (${target})`;
  });
}
function npmGapProblem(text) {
  const lock = parseJson(text)?.value;
  const packages = isRecord(lock) ? lock["packages"] : void 0;
  if (!isRecord(packages)) return void 0;
  return firstProblem(Object.entries(packages), ([path2, entry]) => {
    if (!isRecord(entry)) return void 0;
    if (entry["link"] === true) return npmLinkProblem(packages, npmAt(path2), entry["resolved"]);
    return npmEdgeProblem(packages, path2, entry);
  });
}
var FORMATS = /* @__PURE__ */ new Map([
  ["pnpm-lock.yaml", { structure: pnpmProblem, gap: pnpmGapProblem }],
  ["package-lock.json", { structure: npmProblem, gap: npmGapProblem }],
  ["yarn.lock", { structure: yarnProblem, gap: yarnGapProblem }]
]);
var invalid = (reason) => ({ kind: "invalid", reason });
function readLockfileEffects(file, text) {
  const format = FORMATS.get(file);
  if (format === void 0) {
    return invalid(`${file} is not a lockfile this reader knows (${LOCKFILES.join(", ")})`);
  }
  if (text.trim() === "") return invalid("the file is empty");
  const problem = format.structure(text) ?? format.gap(text);
  if (problem !== void 0) return invalid(problem);
  return { kind: "ok", items: effectChainItems(file, text) };
}

// packages/cli/src/check/effect-deny.ts
var DEFAULT_EFFECT_ALLOW_LIST_PATH = "effect-allow-list.json";
var PREFIX = "effect-deny:";
var UNPROVEN = ", so it cannot prove the project is free of Effect packages";
var FIRST_PRINTABLE = 32;
var DELETE = 127;
var LAST_C1_CONTROL = 159;
var LINE_SEPARATOR = 8232;
var PARAGRAPH_SEPARATOR = 8233;
function needsEscape(code) {
  if (code < FIRST_PRINTABLE) return true;
  if (code >= DELETE && code <= LAST_C1_CONTROL) return true;
  return code === LINE_SEPARATOR || code === PARAGRAPH_SEPARATOR;
}
function visible(line) {
  return Array.from(line, (character) => {
    const code = character.codePointAt(0) ?? 0;
    return needsEscape(code) ? `\\u${code.toString(16).padStart(4, "0")}` : character;
  }).join("");
}
var usage = (...problems) => ({
  code: ExitCode.USAGE,
  lines: problems.map((problem) => `${PREFIX} ${problem}`)
});
var stop = (...problems) => ({
  kind: "stop",
  outcome: usage(...problems)
});
function readAllowList(input) {
  const given = input.allowListPath ?? "";
  const named = given !== "";
  const listPath = named ? given : DEFAULT_EFFECT_ALLOW_LIST_PATH;
  const found = input.read(path.resolve(input.cwd, listPath));
  if (found.kind === "unreadable") return stop(`cannot read allow-list ${listPath}: ${found.code}`);
  if (found.kind === "missing") {
    if (!named) return { kind: "entries", entries: [] };
    return stop(`allow-list ${listPath} (from EFFECT_ALLOW_LIST) does not exist`);
  }
  const parsed = parseAllowList(found.text, listPath);
  if (parsed.errors.length > 0) return stop(...parsed.errors);
  return { kind: "entries", entries: parsed.entries };
}
function verdictLine(item, verdict) {
  if (verdict.kind === "not-listed") {
    return {
      line: `${PREFIX} ERROR ${item.chain} is an Effect package (ST-46, C-05). Remove the package that pulls it in, or add an entry with a reason and an expiry date to your allow-list.`,
      denied: true
    };
  }
  const { name, until, reason } = verdict.entry;
  if (verdict.kind === "warning") {
    return {
      line: `${PREFIX} WARNING ${item.chain} is allowed by the allow-list until ${until}: ${reason}`,
      denied: false
    };
  }
  return {
    line: `${PREFIX} ERROR ${item.chain}: the allow-list entry for ${name} expired on ${until}. Remove the package, or set a new date and give a new reason.`,
    denied: true
  };
}
function judge(lockfile, items, entries, today) {
  if (items.length === 0) {
    return { code: ExitCode.OK, lines: [`${PREFIX} no Effect package in ${lockfile}`] };
  }
  const verdicts = items.map(
    (item) => verdictLine(item, allowListVerdict(item.name, entries, today))
  );
  return {
    code: verdicts.some((verdict) => verdict.denied) ? ExitCode.FINDINGS : ExitCode.OK,
    lines: verdicts.map((verdict) => verdict.line)
  };
}
function readLockfile(input, entries) {
  for (const lockfile of LOCKFILES) {
    const found = input.read(path.resolve(input.cwd, lockfile));
    if (found.kind === "missing") continue;
    if (found.kind === "unreadable") {
      return usage(`cannot read lockfile ${lockfile}: ${found.code}${UNPROVEN}`);
    }
    const effects = readLockfileEffects(lockfile, found.text);
    if (effects.kind === "invalid") {
      return usage(`cannot read lockfile ${lockfile}: ${effects.reason}${UNPROVEN}`);
    }
    return judge(lockfile, effects.items, entries, input.today);
  }
  return usage(`no lockfile in ${input.cwd} (looked for ${LOCKFILES.join(", ")})`);
}
var unreadableProperty = (field) => usage(`input property "${field}" could not be read`);
function decide(input) {
  const cwd = settleSync(() => input.cwd);
  if (cwd.kind !== "ok") return unreadableProperty("cwd");
  const allowListPath = settleSync(() => input.allowListPath);
  if (allowListPath.kind !== "ok") return unreadableProperty("allowListPath");
  const today = settleSync(() => input.today);
  if (today.kind !== "ok") return unreadableProperty("today");
  const read = settleSync(() => input.read);
  if (read.kind !== "ok") return unreadableProperty("read");
  const taken = {
    cwd: cwd.value,
    allowListPath: allowListPath.value,
    today: today.value,
    read: read.value
  };
  const list = readAllowList(taken);
  return list.kind === "stop" ? list.outcome : readLockfile(taken, list.entries);
}
function runEffectDeny(input) {
  const outcome = decide(input);
  return { code: outcome.code, lines: outcome.lines.map(visible) };
}
function readFileResult(file) {
  const read = settleSync(() => readFileSync(file, "utf8"));
  if (read.kind === "ok") return { kind: "text", text: read.value };
  const code = errorCode(causeOf(read));
  if (code === "ENOENT") return { kind: "missing" };
  return { kind: "unreadable", code: code ?? "unknown error" };
}
function runHere() {
  const cwd = workingDirectory();
  if (cwd.kind !== "ok") {
    const problem = usage(`cannot read working directory: ${outcomeMessage(cwd)}`);
    return { code: problem.code, lines: problem.lines.map(visible) };
  }
  return runEffectDeny({
    cwd: cwd.value,
    allowListPath: process3.env["EFFECT_ALLOW_LIST"],
    today: utcDate(/* @__PURE__ */ new Date()),
    read: readFileResult
  });
}
function isEntry() {
  const entry = entryPath();
  if (entry === import.meta.filename) return true;
  if (entry === void 0) return false;
  const real = settleSync(() => realpathSync(entry));
  return real.kind === "ok" && real.value === import.meta.filename;
}
if (isEntry()) {
  const outcome = runHere();
  for (const line of outcome.lines) process3.stdout.write(`${line}
`);
  process3.exitCode = outcome.code;
}
export {
  DEFAULT_EFFECT_ALLOW_LIST_PATH,
  runEffectDeny
};
