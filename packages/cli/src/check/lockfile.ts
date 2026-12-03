// Reads these lockfile shapes with no dependency: pnpm v5 to v9 (one or more YAML documents),
// npm `lockfileVersion` 1 to 3, yarn classic (v1) and yarn berry. A package installed through an
// npm alias is named by the real package, never by the alias.
import { isEffectPackage } from './package-json.ts';

/** Lockfiles the check reads, in the order they are looked up. */
export const LOCKFILES: readonly string[] = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock'];

/** An installed Effect package: its real name and the parent chain that brings it in. */
export interface EffectChain {
  readonly name: string;
  readonly chain: string;
}

/** One installed package in a dependency graph. */
interface GraphNode {
  readonly name: string;
  readonly version: string;
  readonly children: readonly string[];
}

/** Installed packages by id, plus the ids the project itself depends on. */
interface Graph {
  readonly nodes: ReadonlyMap<string, GraphNode>;
  readonly roots: readonly string[];
}

const label = (node: GraphNode): string => `${node.name}@${node.version}`;

/** Breadth-first walk from the roots: each reachable id maps to the id it was first reached from. */
function parentMap(graph: Graph): ReadonlyMap<string, string | undefined> {
  const parent = new Map<string, string | undefined>();
  const queue: string[] = [];
  const reach = (id: string, from: string | undefined): void => {
    if (!graph.nodes.has(id) || parent.has(id)) return;
    parent.set(id, from);
    queue.push(id);
  };
  for (const root of graph.roots) reach(root, undefined);
  for (let index = 0; index < queue.length; index += 1) {
    const id = queue[index] ?? '';
    for (const child of graph.nodes.get(id)?.children ?? []) reach(child, id);
  }
  return parent;
}

/** The labels from a root down to `id`, following the parent map. */
function chainTo(
  graph: Graph,
  parent: ReadonlyMap<string, string | undefined>,
  id: string,
): readonly string[] {
  const parts: string[] = [];
  let current: string | undefined = id;
  while (current !== undefined) {
    const at = graph.nodes.get(current);
    if (at !== undefined) parts.unshift(label(at));
    current = parent.get(current);
  }
  return parts;
}

/** One item per chain, in the default string order of the chains. */
function uniqueByChain(items: readonly EffectChain[]): readonly EffectChain[] {
  const found = new Map(items.map((item) => [item.chain, item]));
  return [...found.keys()].sort().flatMap((chain) => found.get(chain) ?? []);
}

/** Parent chains (`a@1 > b@2`) from a root to each Effect package; an unreachable package is its own chain. */
function effectChains(graph: Graph): readonly EffectChain[] {
  const parent = parentMap(graph);
  const items: EffectChain[] = [];
  for (const [id, node] of graph.nodes) {
    if (!isEffectPackage(node.name)) continue;
    const parts = chainTo(graph, parent, id);
    items.push({ name: node.name, chain: parts.length > 0 ? parts.join(' > ') : label(node) });
  }
  return uniqueByChain(items);
}

// ---- pnpm-lock.yaml: a small indentation parser (no YAML dependency) ----

export interface YamlNode {
  readonly key: string;
  readonly value: string;
  readonly children: YamlNode[];
}

const unquote = (text: string): string => {
  const quote = text.charAt(0);
  return (quote === "'" || quote === '"') && text.endsWith(quote) && text.length >= 2
    ? text.slice(1, -1)
    : text;
};

/** Splits `key: value` (the key may be quoted); returns undefined for lines that are not mappings. */
export function splitMapping(text: string): { key: string; value: string } | undefined {
  const quote = text.charAt(0);
  let end = -1;
  if (quote === "'" || quote === '"') {
    const close = text.indexOf(quote, 1);
    if (close > 0 && text.charAt(close + 1) === ':') end = close + 1;
  } else {
    const match = /:(\s|$)/.exec(text);
    if (match !== null) end = match.index;
  }
  if (end < 0) return undefined;
  return { key: unquote(text.slice(0, end)), value: unquote(text.slice(end + 1).trim()) };
}

export function parseYaml(text: string): readonly YamlNode[] {
  const roots: YamlNode[] = [];
  const stack: { indent: number; node: YamlNode }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const mapping = splitMapping(trimmed);
    if (mapping === undefined) continue;
    const indent = raw.length - raw.trimStart().length;
    while (stack.length > 0 && (stack[stack.length - 1]?.indent ?? -1) >= indent) stack.pop();
    const node: YamlNode = { ...mapping, children: [] };
    const top = stack[stack.length - 1];
    if (top === undefined) roots.push(node);
    else top.node.children.push(node);
    stack.push({ indent, node });
  }
  return roots;
}

export const child = (node: YamlNode | undefined, key: string): YamlNode | undefined =>
  node?.children.find((entry) => entry.key === key);

export const DEP_SECTIONS: readonly string[] = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
];

/** `name@version(peers)` of a pnpm key (v9 and v6 `/name@version`, v5 `/name/version`). */
export function pnpmId(key: string): string {
  const bare = key.startsWith('/') ? key.slice(1) : key;
  if (bare.indexOf('@', 1) > 0 || !key.startsWith('/')) return bare;
  const slash = bare.lastIndexOf('/');
  return slash > 0 ? `${bare.slice(0, slash)}@${bare.slice(slash + 1)}` : bare;
}

export function nodeOf(id: string, children: readonly string[]): GraphNode {
  const at = id.indexOf('@', 1);
  const name = at > 0 ? id.slice(0, at) : id;
  const rest = at > 0 ? id.slice(at + 1) : '';
  const paren = rest.indexOf('(');
  return { name, version: paren >= 0 ? rest.slice(0, paren) : rest, children };
}

/** A v9 alias target: not a plain version, with an `@` after the first character and before any `:` or `(`. */
const PNPM_ALIAS = /^(?!\d+\.\d+\.\d+)[^:(]+@/;

/** The id a dependency edge of pnpm points at: a v5 or v6 path, a v9 alias target, or `name@version`. */
export function pnpmEdgeId(name: string, version: string): string {
  if (version.startsWith('/')) return pnpmId(version);
  return PNPM_ALIAS.test(version) ? version : `${name}@${version}`;
}

/** Dependency entries of a pnpm block as `name@version` ids; the version sits in `version:` (importers) or is the value. */
function pnpmDeps(block: YamlNode | undefined): readonly string[] {
  const ids: string[] = [];
  for (const section of DEP_SECTIONS) {
    for (const dep of child(block, section)?.children ?? []) {
      const version = child(dep, 'version')?.value ?? dep.value;
      ids.push(pnpmEdgeId(dep.key, version));
    }
  }
  return ids;
}

export const isDocumentMarker = (line: string): boolean => line.trimEnd() === '---';

/** The YAML documents of a pnpm lockfile (pnpm 11 and later write several, split by `---` lines); empty ones are dropped. */
export function pnpmDocuments(text: string): readonly string[] {
  const documents: string[][] = [[]];
  for (const line of text.split(/\r?\n/)) {
    if (isDocumentMarker(line)) documents.push([]);
    else documents[documents.length - 1]?.push(line);
  }
  return documents
    .filter((lines) => lines.some((line) => line.trim() !== '' && !line.trim().startsWith('#')))
    .map((lines) => lines.join('\n'));
}

export function pnpmGraph(text: string): Graph {
  const tree = parseYaml(text);
  const top = (key: string): YamlNode | undefined => tree.find((node) => node.key === key);
  const nodes = new Map<string, GraphNode>();
  for (const sectionName of ['packages', 'snapshots']) {
    for (const entry of top(sectionName)?.children ?? []) {
      const id = pnpmId(entry.key);
      const children = pnpmDeps(entry);
      const known = nodes.get(id);
      if (known === undefined || children.length > 0) nodes.set(id, nodeOf(id, children));
    }
  }
  const roots: string[] = [...pnpmDeps({ key: '', value: '', children: [...tree] })];
  for (const importer of top('importers')?.children ?? []) roots.push(...pnpmDeps(importer));
  return { nodes, roots };
}

// ---- package-lock.json ----

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const MODULES = 'node_modules/';

function npmDepNames(entry: unknown): readonly string[] {
  if (!isRecord(entry)) return [];
  const names: string[] = [];
  for (const field of [...DEP_SECTIONS, 'peerDependencies']) {
    const deps = entry[field];
    if (isRecord(deps)) names.push(...Object.keys(deps));
  }
  return names;
}

/** The real package name of a `packages` entry: its `name` field (an alias), else the folder name after the last `node_modules/`. */
function npmEntryName(path: string, entry: unknown): string {
  const declared = isRecord(entry) ? entry['name'] : undefined;
  if (typeof declared === 'string' && declared !== '') return declared;
  return path.slice(path.lastIndexOf(MODULES) + MODULES.length);
}

const NPM_ALIAS = 'npm:';

/** Name and version of an npm v1 entry; a version `npm:<name>@<version>` is an alias, so `<name>` is the real package. */
function npmV1Alias(key: string, entry: unknown): { name: string; version: string } {
  const version = isRecord(entry) && typeof entry['version'] === 'string' ? entry['version'] : '';
  if (!version.startsWith(NPM_ALIAS)) return { name: key, version };
  const target = version.slice(NPM_ALIAS.length);
  const at = target.lastIndexOf('@');
  if (at <= 0) return { name: target, version: '' };
  return { name: target.slice(0, at), version: target.slice(at + 1) };
}

/** The `packages` path that npm's lookup gives the dependency `name` of the entry at `from`. */
export function npmResolve(
  packages: Readonly<Record<string, unknown>>,
  from: string,
  name: string,
): string {
  let base = from;
  for (;;) {
    const candidate = `${base === '' ? '' : `${base}/`}${MODULES}${name}`;
    if (candidate in packages) return candidate;
    const cut = base.lastIndexOf(`/${MODULES}`);
    if (base === '' || (cut < 0 && !base.startsWith(MODULES))) return `${MODULES}${name}`;
    base = cut < 0 ? '' : base.slice(0, cut);
  }
}

function npmGraph(lock: Readonly<Record<string, unknown>>): Graph {
  const nodes = new Map<string, GraphNode>();
  const packages = lock['packages'];
  if (isRecord(packages)) {
    for (const [path, entry] of Object.entries(packages)) {
      if (path === '') continue;
      const version =
        isRecord(entry) && typeof entry['version'] === 'string' ? entry['version'] : '';
      nodes.set(path, {
        name: npmEntryName(path, entry),
        version,
        children: npmDepNames(entry).map((dep) => npmResolve(packages, path, dep)),
      });
    }
    return { nodes, roots: npmDepNames(packages['']).map((dep) => npmResolve(packages, '', dep)) };
  }
  const walk = (deps: unknown, prefix: string, ids: string[]): void => {
    if (!isRecord(deps)) return;
    for (const [name, entry] of Object.entries(deps)) {
      const id = `${prefix}/${name}`;
      const inner: string[] = [];
      if (isRecord(entry)) walk(entry['dependencies'], id, inner);
      nodes.set(id, { ...npmV1Alias(name, entry), children: inner });
      ids.push(id);
    }
  };
  const roots: string[] = [];
  walk(lock['dependencies'], '', roots);
  return { nodes, roots };
}

// ---- yarn.lock (classic and berry) ----

/** First token of a yarn line, quoted or not, and the text after it. */
export function yarnToken(text: string): { token: string; rest: string } {
  const quote = text.charAt(0);
  if (quote === '"' || quote === "'") {
    const close = text.indexOf(quote, 1);
    if (close > 0) return { token: text.slice(1, close), rest: text.slice(close + 1) };
  }
  const match = /^[^\s:]+/.exec(text);
  const token = match?.[0] ?? text;
  return { token, rest: text.slice(token.length) };
}

interface YarnBlock {
  readonly descriptors: string[];
  version: string;
  readonly deps: { name: string; range: string; optional: boolean }[];
}

const yarnValue = (rest: string): string => unquote(rest.replace(/^:?\s*/, '').trim());

const isDepsHeader = (token: string, rest: string): boolean =>
  (token === 'dependencies' || token === 'optionalDependencies') && rest.trim() === ':';

/** The descriptors of a block header. Classic quotes each (`"a@1", "a@2"`), berry quotes the whole key (`"a@1, a@2"`); a descriptor holds no quote, so each part loses one quote at each end. */
export function yarnDescriptors(header: string): string[] {
  return header
    .replace(/:$/, '')
    .split(',')
    .map((part) => part.trim().replace(/^["']/, '').replace(/["']$/, ''));
}

/** `<alias>@npm:<name>@<range>` (the name may be scoped) captures `<name>`; a plain `effect@npm:^3.9.0` does not match. */
const YARN_ALIAS = /^@?[^@]+@npm:(@?[^@]+)@/;

/** The package name of a block, from its first descriptor; an alias is named by the real package. */
function yarnBlockName(descriptor: string): string {
  const alias = YARN_ALIAS.exec(descriptor)?.[1];
  if (alias !== undefined) return alias;
  const at = descriptor.indexOf('@', 1);
  return at > 0 ? descriptor.slice(0, at) : descriptor;
}

/** Reads the unindented `a@1, "b@2":` header lines into blocks and fills each from its indented lines. */
export function parseYarnBlocks(text: string): readonly YarnBlock[] {
  const blocks: YarnBlock[] = [];
  let current: YarnBlock | undefined;
  let inDeps = false;
  let optional = false;
  for (const raw of text.split(/\r?\n/)) {
    if (raw.trim() === '' || raw.trimStart().startsWith('#')) continue;
    const indent = raw.length - raw.trimStart().length;
    const body = raw.trim();
    if (indent === 0) {
      current = { descriptors: yarnDescriptors(body), version: '', deps: [] };
      blocks.push(current);
      inDeps = false;
      continue;
    }
    if (current === undefined) continue;
    const { token, rest } = yarnToken(body);
    if (indent === 2) {
      inDeps = isDepsHeader(token, rest);
      optional = token === 'optionalDependencies';
      if (token === 'version') current.version = yarnValue(rest);
    } else if (inDeps && indent >= 4) {
      current.deps.push({ name: token, range: yarnValue(rest), optional });
    }
  }
  return blocks;
}

/** The block that satisfies a dependency range; berry writes the descriptor with an `npm:` protocol. */
export const yarnDepTarget = (
  byDescriptor: ReadonlyMap<string, string>,
  dep: { readonly name: string; readonly range: string },
): string | undefined =>
  byDescriptor.get(`${dep.name}@${dep.range}`) ?? byDescriptor.get(`${dep.name}@npm:${dep.range}`);

/** Links each block's dependency ranges to the blocks that satisfy them; blocks nobody uses are the roots. */
function yarnGraph(text: string): Graph {
  const blocks = parseYarnBlocks(text);
  const byDescriptor = new Map<string, string>();
  const nodes = new Map<string, GraphNode>();
  const idOf = (block: YarnBlock): string => block.descriptors[0] ?? '';
  for (const block of blocks)
    for (const descriptor of block.descriptors) byDescriptor.set(descriptor, idOf(block));
  const referenced = new Set<string>();
  for (const block of blocks) {
    const first = idOf(block);
    const children: string[] = [];
    for (const dep of block.deps) {
      const target = yarnDepTarget(byDescriptor, dep);
      if (target === undefined) continue;
      children.push(target);
      referenced.add(target);
    }
    nodes.set(first, {
      name: yarnBlockName(first),
      version: block.version,
      children,
    });
  }
  return { nodes, roots: [...nodes.keys()].filter((id) => !referenced.has(id)) };
}

/** Every Effect package of one lockfile, sorted by chain; `file` picks the format by its name. */
export function effectChainItems(file: string, text: string): readonly EffectChain[] {
  if (file.endsWith('.json')) {
    const parsed: unknown = JSON.parse(text);
    return isRecord(parsed) ? effectChains(npmGraph(parsed)) : [];
  }
  if (file.endsWith('.lock')) return effectChains(yarnGraph(text));
  const items = pnpmDocuments(text).flatMap((document) => effectChains(pnpmGraph(document)));
  return uniqueByChain(items);
}

/** Parent chains of every Effect package in one lockfile. */
export function lockfileChains(file: string, text: string): readonly string[] {
  return effectChainItems(file, text).map((item) => item.chain);
}
