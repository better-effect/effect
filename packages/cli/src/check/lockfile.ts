import { child, parseYaml, unquote } from './lockfile-yaml.ts';
import type { YamlNode } from './lockfile-yaml.ts';
import { isEffectPackage } from './package-json.ts';

export const LOCKFILES: readonly string[] = Object.freeze([
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
]);

export interface EffectChain {
  readonly name: string;
  readonly chain: string;
}

interface GraphNode {
  readonly name: string;
  readonly version: string;
  readonly children: readonly string[];
}

interface Graph {
  readonly nodes: ReadonlyMap<string, GraphNode>;
  readonly roots: readonly string[];
}

const label = (node: GraphNode): string => `${node.name}@${node.version}`;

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
    for (const dependency of graph.nodes.get(id)?.children ?? []) reach(dependency, id);
  }
  return parent;
}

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

function uniqueByChain(items: readonly EffectChain[]): readonly EffectChain[] {
  const found = new Map(items.map((item) => [item.chain, item]));
  return [...found.keys()].toSorted().flatMap((chain) => found.get(chain) ?? []);
}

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

export const DEP_SECTIONS: readonly string[] = Object.freeze([
  'dependencies',
  'devDependencies',
  'optionalDependencies',
]);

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

const PNPM_ALIAS = Object.freeze(/^(?!\d+\.\d+\.\d+)[^:(]+@/);

export function pnpmEdgeId(name: string, version: string): string {
  if (version.startsWith('/')) return pnpmId(version);
  return PNPM_ALIAS.test(version) ? version : `${name}@${version}`;
}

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

function npmEntryName(path: string, entry: unknown): string {
  const declared = isRecord(entry) ? entry['name'] : undefined;
  if (typeof declared === 'string' && declared !== '') return declared;
  return path.slice(path.lastIndexOf(MODULES) + MODULES.length);
}

const NPM_ALIAS = 'npm:';

function npmV1Alias(key: string, entry: unknown): { name: string; version: string } {
  const version = isRecord(entry) && typeof entry['version'] === 'string' ? entry['version'] : '';
  if (!version.startsWith(NPM_ALIAS)) return { name: key, version };
  const target = version.slice(NPM_ALIAS.length);
  const at = target.lastIndexOf('@');
  if (at <= 0) return { name: target, version: '' };
  return { name: target.slice(0, at), version: target.slice(at + 1) };
}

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

export function yarnDescriptors(header: string): string[] {
  return header
    .replace(/:$/, '')
    .split(',')
    .map((part) => part.trim().replace(/^["']/, '').replace(/["']$/, ''));
}

const YARN_ALIAS = Object.freeze(/^@?[^@]+@npm:(@?[^@]+)@/);

function yarnBlockName(descriptor: string): string {
  const alias = YARN_ALIAS.exec(descriptor)?.[1];
  if (alias !== undefined) return alias;
  const at = descriptor.indexOf('@', 1);
  return at > 0 ? descriptor.slice(0, at) : descriptor;
}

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

export const yarnDepTarget = (
  byDescriptor: ReadonlyMap<string, string>,
  dep: { readonly name: string; readonly range: string },
): string | undefined =>
  byDescriptor.get(`${dep.name}@${dep.range}`) ?? byDescriptor.get(`${dep.name}@npm:${dep.range}`);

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

export function effectChainItems(file: string, text: string): readonly EffectChain[] {
  if (file.endsWith('.json')) {
    const parsed: unknown = JSON.parse(text);
    return isRecord(parsed) ? effectChains(npmGraph(parsed)) : [];
  }
  if (file.endsWith('.lock')) return effectChains(yarnGraph(text));
  const items = pnpmDocuments(text).flatMap((document) => effectChains(pnpmGraph(document)));
  return uniqueByChain(items);
}

export function lockfileChains(file: string, text: string): readonly string[] {
  return effectChainItems(file, text).map((item) => item.chain);
}
