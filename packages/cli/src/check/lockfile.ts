import { child, parseYaml, unquote } from './lockfile-yaml.ts';
import type { YamlNode } from './lockfile-yaml.ts';
import { isEffectPackage } from './package-json.ts';
import { isRecord } from '@better-effect/kernel/guards';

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
  for (const id of queue) {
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

const PNPM_V5_NAME = Object.freeze(/^\/(?:@[^/@]+\/)?[^/@]+(?=\/)/);
const PNPM_V5_VERSION = Object.freeze(/^[^/_(]/);

export function pnpmId(key: string): string {
  const name = PNPM_V5_NAME.exec(key)?.[0];
  if (name === undefined) return key.startsWith('/') ? key.slice(1) : key;
  const version = key.slice(name.length + 1);
  return PNPM_V5_VERSION.test(version) ? `${name.slice(1)}@${version}` : name.slice(1);
}

const PNPM_NODE_VERSION = Object.freeze(/^(?:\d+\.\d+\.\d+[^_(]*|[^(]*)/);

export function nodeOf(id: string, children: readonly string[]): GraphNode {
  const at = id.indexOf('@', 1);
  const name = at > 0 ? id.slice(0, at) : id;
  const rest = at > 0 ? id.slice(at + 1) : '';
  return { name, version: PNPM_NODE_VERSION.exec(rest)?.[0] ?? '', children };
}

const PNPM_ALIAS = Object.freeze(/^(?!\d+\.\d+\.\d+)[^:(]+@/);

const PNPM_BARE_FORMAT = Object.freeze(/^[56](?:\.|$)/);
const PNPM_BARE_KEY = Object.freeze(/^[^/].*[/:]/);
const PNPM_PLAIN_VERSION = Object.freeze(/^\d[\w.+-]*$/);
const PACKAGE_NAME = Object.freeze(/^(?:@[\w-][\w.-]*\/)?[\w-][\w.-]*$/);

export const isPackageName = (text: string): boolean => PACKAGE_NAME.test(text);

export const isPnpmBareKey = (lockfileVersion: string, key: string): boolean =>
  PNPM_BARE_FORMAT.test(lockfileVersion) && PNPM_BARE_KEY.test(key);

const pnpmBareId = (key: string): string => `/${key}`;

function pnpmBareNode(entry: YamlNode, children: readonly string[]): GraphNode {
  const name = child(entry, 'name')?.value ?? '';
  if (!isPackageName(name)) return nodeOf(entry.key, children);
  const version = child(entry, 'version')?.value ?? '';
  return { name, version: PNPM_PLAIN_VERSION.test(version) ? version : entry.key, children };
}

export function pnpmEdgeId(name: string, version: string, bareKeys: ReadonlySet<string>): string {
  if (bareKeys.has(version)) return pnpmBareId(version);
  if (version.startsWith('/')) return pnpmId(version);
  return PNPM_ALIAS.test(version) ? version : `${name}@${version}`;
}

function pnpmDeps(block: YamlNode | undefined, bareKeys: ReadonlySet<string>): readonly string[] {
  const ids: string[] = [];
  for (const section of DEP_SECTIONS) {
    for (const dep of child(block, section)?.children ?? []) {
      const version = child(dep, 'version')?.value ?? dep.value;
      ids.push(pnpmEdgeId(dep.key, version, bareKeys));
    }
  }
  return ids;
}

export const isDocumentMarker = (line: string): boolean => line.trimEnd() === '---';

export function pnpmDocuments(text: string): readonly string[] {
  const documents: string[][] = [[]];
  for (const line of text.split(/\r?\n/)) {
    if (isDocumentMarker(line)) documents.push([]);
    else documents.at(-1)?.push(line);
  }
  return documents
    .filter((lines) => lines.some((line) => line.trim() !== '' && !line.trim().startsWith('#')))
    .map((lines) => lines.join('\n'));
}

interface PnpmGraph extends Graph {
  readonly bareKeys: ReadonlySet<string>;
}

export function pnpmGraph(text: string): PnpmGraph {
  const tree = parseYaml(text);
  const childrenOf = (key: string): readonly YamlNode[] =>
    tree.find((node) => node.key === key)?.children ?? [];
  const format = tree.find((node) => node.key === 'lockfileVersion')?.value ?? '';
  const entries = [...childrenOf('packages'), ...childrenOf('snapshots')];
  const keys = entries.map((entry) => entry.key);
  const bareKeys = new Set(keys.filter((key) => isPnpmBareKey(format, key)));
  const nodes = new Map<string, GraphNode>();
  for (const entry of entries) {
    const bare = bareKeys.has(entry.key);
    const id = bare ? pnpmBareId(entry.key) : pnpmId(entry.key);
    const children = pnpmDeps(entry, bareKeys);
    if (nodes.has(id) && children.length === 0) continue;
    nodes.set(id, bare ? pnpmBareNode(entry, children) : nodeOf(id, children));
  }
  const root: YamlNode = { key: '', value: '', children: [...tree] };
  const blocks = [root, ...childrenOf('importers')];
  const roots = blocks.flatMap((block) => pnpmDeps(block, bareKeys));
  return { nodes, roots, bareKeys };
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
  resolution: string;
  resolutionCount: number;
  readonly deps: { name: string; range: string; optional: boolean }[];
}

const yarnValue = (rest: string): string => unquote(rest.replace(/^:?\s*/, '').trim());

const isDepsHeader = (token: string, rest: string): boolean =>
  (token === 'dependencies' || token === 'optionalDependencies') && rest.trim() === ':';

const YARN_SEPARATOR = Object.freeze(/,\s+/);

export function yarnDescriptors(header: string): string[] {
  return header
    .replace(/:$/, '')
    .split(YARN_SEPARATOR)
    .map((part) => part.trim().replace(/^["']/, '').replace(/["']$/, ''));
}

const YARN_ALIAS = Object.freeze(/^@?[^@]+@npm:(@?[^@]+)@/);

function yarnBlockName(descriptor: string): string {
  const alias = YARN_ALIAS.exec(descriptor)?.[1];
  if (alias !== undefined) return alias;
  const at = descriptor.indexOf('@', 1);
  return at > 0 ? descriptor.slice(0, at) : descriptor;
}

const YARN_LOCATOR = '::locator=';

export const isBoundDescriptor = (descriptor: string): boolean => descriptor.includes(YARN_LOCATOR);

export function yarnName({ descriptors, resolution }: YarnBlock): string | undefined {
  if (!descriptors.some(isBoundDescriptor)) return yarnBlockName(descriptors[0] ?? '');
  const name = /^(@?[^@]+)@/.exec(resolution)?.[1] ?? '';
  return isPackageName(name) ? name : undefined;
}

function readYarnField(block: YarnBlock, token: string, rest: string): void {
  if (token === 'version') block.version = yarnValue(rest);
  if (token !== 'resolution') return;
  block.resolution = yarnValue(rest);
  block.resolutionCount += 1;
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
      const descriptors = yarnDescriptors(body);
      current = { descriptors, version: '', resolution: '', resolutionCount: 0, deps: [] };
      blocks.push(current);
      inDeps = false;
      continue;
    }
    if (current === undefined) continue;
    const { token, rest } = yarnToken(body);
    if (indent === 2) {
      inDeps = isDepsHeader(token, rest);
      optional = token === 'optionalDependencies';
      readYarnField(current, token, rest);
    } else if (inDeps && indent >= 4) {
      current.deps.push({ name: token, range: yarnValue(rest), optional });
    }
  }
  return blocks;
}

export function yarnDepTarget(
  byDescriptor: ReadonlyMap<string, string>,
  resolution: string,
  dep: { readonly name: string; readonly range: string },
): string | undefined {
  const own = `${dep.name}@${dep.range}`;
  const unbound = byDescriptor.get(own) ?? byDescriptor.get(`${dep.name}@npm:${dep.range}`);
  if (unbound !== undefined) return unbound;
  if (resolution === '' || !resolution.isWellFormed()) return undefined;
  return byDescriptor.get(`${own}${YARN_LOCATOR}${encodeURIComponent(resolution)}`);
}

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
      const target = yarnDepTarget(byDescriptor, block.resolution, dep);
      if (target === undefined) continue;
      children.push(target);
      referenced.add(target);
    }
    nodes.set(first, {
      name: yarnName(block) ?? yarnBlockName(first),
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
