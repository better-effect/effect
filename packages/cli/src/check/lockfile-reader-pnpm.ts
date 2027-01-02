import {
  DEP_SECTIONS,
  isDocumentMarker,
  isPackageName,
  isPnpmBareKey,
  nodeOf,
  pnpmDocuments,
  pnpmEdgeId,
  pnpmGraph,
  pnpmId,
} from './lockfile.ts';
import { firstProblem, indentOf, OPTIONAL_DEPENDENCIES, onContent } from './lockfile-checks.ts';
import { child, parseYaml, splitMapping } from './lockfile-yaml.ts';
import type { YamlNode } from './lockfile-yaml.ts';

const PNPM_BOOT_SECTIONS: readonly string[] = Object.freeze([
  'configDependencies',
  'packageManagerDependencies',
]);
const PNPM_ENTRY_MAPS: readonly string[] = Object.freeze(['packages', 'snapshots']);
const PNPM_MAJORS: readonly string[] = Object.freeze(['5', '6', '9']);
const PNPM_BLOCK_HEADER = Object.freeze(/: [|>][1-9+-]{0,2}$/);

interface PnpmFormat {
  version: string;
  readonly names: Map<string, string>;
}

const newFormat = (): PnpmFormat => ({ version: '', names: new Map() });

interface PnpmLine {
  readonly format: PnpmFormat;
  readonly line: number;
  readonly indent: number;
  readonly path: readonly string[];
  readonly value: string;
  readonly block: boolean;
  readonly keys: Set<string>;
  readonly children: PnpmLine[];
}

interface PnpmScope {
  format: PnpmFormat;
  open: PnpmLine[];
  keys: Set<string>;
  textBelow: number | undefined;
}

const isListItem = (text: string): boolean => text === '-' || text.startsWith('- ');

function pnpmMapping(scope: PnpmScope, raw: string, line: number): PnpmLine | string {
  const mapping = splitMapping(raw.trim());
  if (mapping === undefined) return `line ${String(line)} is not a YAML mapping: ${raw.trim()}`;
  const parent = scope.open.at(-1);
  if (parent !== undefined && parent.value !== '') {
    return `line ${String(line)} is indented under ${parent.path.join(' > ')}, which has a value`;
  }
  const path = [...(parent?.path ?? []), mapping.key];
  const siblings = parent?.keys ?? scope.keys;
  if (siblings.has(mapping.key)) return `line ${String(line)}: duplicate key ${path.join(' > ')}`;
  siblings.add(mapping.key);
  const block = PNPM_BLOCK_HEADER.test(raw.trimEnd());
  const indent = indentOf(raw);
  const found = { line, indent, path, value: mapping.value, block, keys: new Set<string>() };
  const added: PnpmLine = { ...found, format: scope.format, children: [] };
  parent?.children.push(added);
  scope.open.push(added);
  return added;
}

function pnpmListProblem(scope: PnpmScope, line: number): string | undefined {
  const path = scope.open.at(-1)?.path ?? [];
  if (path.length > 0 && !isPnpmMap(path)) return undefined;
  const under = path.length > 0 ? path.join(' > ') : 'the top level';
  return `line ${String(line)}: a list item under ${under}`;
}

const isBlockText = (scope: PnpmScope, raw: string): boolean =>
  scope.textBelow !== undefined && (raw.trim() === '' || indentOf(raw) > scope.textBelow);

const pnpmContent = (scope: PnpmScope, raw: string, line: number): PnpmLine | string | undefined =>
  onContent(raw, line, (body, indent) => {
    while (scope.open.some((open) => open.indent >= indent)) scope.open.pop();
    return isListItem(body) ? pnpmListProblem(scope, line) : pnpmMapping(scope, raw, line);
  });

function pnpmLine(scope: PnpmScope, raw: string, line: number): PnpmLine | string | undefined {
  if (isBlockText(scope, raw)) return undefined;
  scope.textBelow = undefined;
  if (!isDocumentMarker(raw)) return pnpmContent(scope, raw, line);
  Object.assign(scope, { format: newFormat(), open: [], keys: new Set() });
  return undefined;
}

function noteFormat({ format }: PnpmScope, { path, value }: PnpmLine): void {
  if (path.length === 1 && path[0] === 'lockfileVersion') format.version = value;
}

function pnpmLines(text: string): readonly PnpmLine[] | string {
  const lines: PnpmLine[] = [];
  const scope: PnpmScope = {
    format: newFormat(),
    open: [],
    keys: new Set(),
    textBelow: undefined,
  };
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const found = pnpmLine(scope, raw, index + 1);
    if (typeof found === 'string') return found;
    if (found === undefined) continue;
    noteFormat(scope, found);
    lines.push(found);
    if (found.block) scope.textBelow = found.indent;
  }
  return lines;
}

const isSection = (key: string | undefined, importer: boolean): boolean =>
  key !== undefined &&
  (DEP_SECTIONS.includes(key) || (importer && PNPM_BOOT_SECTIONS.includes(key)));

function isPnpmSection(path: readonly string[]): boolean {
  const [map, , section] = path;
  if (path.length === 1) return isSection(map, false);
  if (path.length !== 3) return false;
  if (map === 'importers') return isSection(section, true);
  return PNPM_ENTRY_MAPS.includes(map ?? '') && isSection(section, false);
}

function isPnpmMap(path: readonly string[]): boolean {
  const [map = ''] = path;
  const grouping = map === 'importers' || PNPM_ENTRY_MAPS.includes(map);
  return (grouping && path.length <= 2) || isPnpmSection(path);
}

const isScalar = (line: PnpmLine): boolean =>
  !line.block && line.value !== '' && line.value !== '{}';

function pnpmDependencyProblem(entry: PnpmLine): string | undefined {
  const [map = ''] = entry.path;
  const nested = PNPM_ENTRY_MAPS.includes(map)
    ? undefined
    : entry.children.find((line) => line.path.at(-1) === 'version');
  if (isScalar(nested ?? entry)) return undefined;
  return `line ${String(entry.line)}: ${entry.path.join(' > ')} has no version`;
}

const isNotMap = ({ path, value, block }: PnpmLine): boolean =>
  isPnpmMap(path) && (block || (value !== '' && value !== '{}'));

function pnpmNameConflict(entry: PnpmLine, key: string, name: string): string | undefined {
  const { names } = entry.format;
  const known = names.get(key) ?? name;
  names.set(key, known);
  if (known === name) return undefined;
  return `line ${String(entry.line)}: package key ${key} is named ${known} and ${name}`;
}

function pnpmKeyProblem(entry: PnpmLine): string | undefined {
  const key = entry.path.at(-1) ?? '';
  const at = `line ${String(entry.line)}: package key ${key}`;
  if (!isPnpmBareKey(entry.format.version, key)) {
    return nodeOf(pnpmId(key), []).version === '' ? `${at} has no version` : undefined;
  }
  const name = entry.children.find((line) => line.path.at(-1) === 'name')?.value ?? '';
  return isPackageName(name) ? pnpmNameConflict(entry, key, name) : `${at} has no name`;
}

function pnpmShapeProblem(entry: PnpmLine): string | undefined {
  const { path, line } = entry;
  const [map = ''] = path;
  if (isNotMap(entry)) {
    return `line ${String(line)}: ${path.join(' > ')} is not a map`;
  }
  if (path.length === 2 && PNPM_ENTRY_MAPS.includes(map)) return pnpmKeyProblem(entry);
  return isPnpmSection(path.slice(0, -1)) ? pnpmDependencyProblem(entry) : undefined;
}

function pnpmVersionProblem(document: string, index: number): string | undefined {
  const at = `document ${String(index + 1)}`;
  const version = parseYaml(document).find((node) => node.key === 'lockfileVersion')?.value;
  if (version === undefined) return `${at} has no top-level lockfileVersion`;
  if (PNPM_MAJORS.includes(version.split('.')[0] ?? '')) return undefined;
  return `${at}: lockfileVersion ${version} is not supported (5.x, 6.x or 9.x)`;
}

export function pnpmProblem(text: string): string | undefined {
  const documents = pnpmDocuments(text);
  if (documents.length === 0) return 'the file has no YAML document';
  const unsupported = firstProblem(documents, pnpmVersionProblem);
  if (unsupported !== undefined) return unsupported;
  const lines = pnpmLines(text);
  return typeof lines === 'string' ? lines : firstProblem(lines, pnpmShapeProblem);
}

interface PnpmSource {
  readonly from: string;
  readonly block: YamlNode;
  readonly sections: readonly string[];
}

function pnpmSources(tree: readonly YamlNode[]): readonly PnpmSource[] {
  const required = DEP_SECTIONS.filter((section) => section !== OPTIONAL_DEPENDENCIES);
  const under = (map: string, sections: readonly string[]): readonly PnpmSource[] =>
    (tree.find((node) => node.key === map)?.children ?? []).map((block) => ({
      from: `${map} > ${block.key}`,
      block,
      sections,
    }));
  const top = { key: '', value: '', children: [...tree] };
  return [
    { from: 'the top level', block: top, sections: required },
    ...under('importers', [...required, ...PNPM_BOOT_SECTIONS]),
    ...PNPM_ENTRY_MAPS.flatMap((map) => under(map, required)),
  ];
}

function pnpmDocumentGap(document: string, index: number): string | undefined {
  const { nodes, bareKeys } = pnpmGraph(document);
  return firstProblem(pnpmSources(parseYaml(document)), ({ from, block, sections }) => {
    const edges = sections.flatMap((section) => child(block, section)?.children ?? []);
    return firstProblem(edges, (dependency) => {
      const version = child(dependency, 'version')?.value ?? dependency.value;
      const id = pnpmEdgeId(dependency.key, version, bareKeys);
      if (version.startsWith('link:') || nodes.has(id)) return undefined;
      return `document ${String(index + 1)}: ${from} depends on ${id}, which has no entry in packages or snapshots`;
    });
  });
}

export const pnpmGapProblem = (text: string): string | undefined =>
  firstProblem(pnpmDocuments(text), pnpmDocumentGap);
