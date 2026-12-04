import {
  DEP_SECTIONS,
  isDocumentMarker,
  nodeOf,
  pnpmDocuments,
  pnpmEdgeId,
  pnpmGraph,
  pnpmId,
} from './lockfile.ts';
import { firstProblem, indentOf, OPTIONAL_DEPENDENCIES, onContent } from './lockfile-checks.ts';
import { child, parseYaml, splitMapping } from './lockfile-yaml.ts';
import type { YamlNode } from './lockfile-yaml.ts';

/** The importer sections of pnpm's own document, which lists what pnpm itself needs (#905). */
const PNPM_BOOT_SECTIONS: readonly string[] = ['configDependencies', 'packageManagerDependencies'];
const PNPM_ENTRY_MAPS: readonly string[] = ['packages', 'snapshots'];
const PNPM_MAJORS: readonly string[] = ['5', '6', '9'];
/** A mapping line that opens a block scalar; the deeper lines after it are its text. */
const PNPM_BLOCK_HEADER = /: [|>][1-9+-]{0,2}$/;

// ---- pnpm-lock.yaml ----

/** One mapping line with the keys that lead to it. */
interface PnpmLine {
  readonly line: number;
  readonly indent: number;
  readonly path: readonly string[];
  readonly value: string;
  readonly block: boolean;
  readonly keys: Set<string>;
  readonly children: PnpmLine[];
}

/** The open lines of the current document, its top-level keys, and the indent of open block text. */
interface PnpmScope {
  open: PnpmLine[];
  keys: Set<string>;
  textBelow: number | undefined;
}

const isListItem = (text: string): boolean => text === '-' || text.startsWith('- ');

/** Adds a mapping line under its parent, or says why it cannot stand there. */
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
  const added: PnpmLine = { ...found, children: [] };
  parent?.children.push(added);
  scope.open.push(added);
  return added;
}

/** A list belongs under a key the walk does not read as a map. */
function pnpmListProblem(scope: PnpmScope, line: number): string | undefined {
  const path = scope.open.at(-1)?.path ?? [];
  if (path.length > 0 && !isPnpmMap(path)) return undefined;
  const under = path.length > 0 ? path.join(' > ') : 'the top level';
  return `line ${String(line)}: a list item under ${under}`;
}

const isBlockText = (scope: PnpmScope, raw: string): boolean =>
  scope.textBelow !== undefined && (raw.trim() === '' || indentOf(raw) > scope.textBelow);

/** A line of a document: the mapping it adds, why it cannot stand, or nothing to check. */
const pnpmContent = (scope: PnpmScope, raw: string, line: number): PnpmLine | string | undefined =>
  onContent(raw, line, (body, indent) => {
    while (scope.open.some((open) => open.indent >= indent)) scope.open.pop();
    return isListItem(body) ? pnpmListProblem(scope, line) : pnpmMapping(scope, raw, line);
  });

/** Reads one line of the file: block text is skipped, and a marker starts the next document. */
function pnpmLine(scope: PnpmScope, raw: string, line: number): PnpmLine | string | undefined {
  if (isBlockText(scope, raw)) return undefined;
  scope.textBelow = undefined;
  if (!isDocumentMarker(raw)) return pnpmContent(scope, raw, line);
  Object.assign(scope, { open: [], keys: new Set() });
  return undefined;
}

/** The mapping lines of the whole file in order, or the first line that has no place in a lockfile. */
function pnpmLines(text: string): readonly PnpmLine[] | string {
  const lines: PnpmLine[] = [];
  const scope: PnpmScope = { open: [], keys: new Set(), textBelow: undefined };
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const found = pnpmLine(scope, raw, index + 1);
    if (typeof found === 'string') return found;
    if (found === undefined) continue;
    lines.push(found);
    if (found.block) scope.textBelow = found.indent;
  }
  return lines;
}

const isSection = (key: string | undefined, importer: boolean): boolean =>
  key !== undefined &&
  (DEP_SECTIONS.includes(key) || (importer && PNPM_BOOT_SECTIONS.includes(key)));

/** Whether the path is a dependency section: at the top level, or under an importer or an entry. */
function isPnpmSection(path: readonly string[]): boolean {
  const [map, , section] = path;
  if (path.length === 1) return isSection(map, false);
  if (path.length !== 3) return false;
  if (map === 'importers') return isSection(section, true);
  return PNPM_ENTRY_MAPS.includes(map ?? '') && isSection(section, false);
}

/** Whether the walk reads the line at this path as a map. */
function isPnpmMap(path: readonly string[]): boolean {
  const [map = ''] = path;
  const grouping = map === 'importers' || PNPM_ENTRY_MAPS.includes(map);
  return (grouping && path.length <= 2) || isPnpmSection(path);
}

const isScalar = (line: PnpmLine): boolean =>
  !line.block && line.value !== '' && line.value !== '{}';

/** A dependency has its version in the value, or, outside `packages` and `snapshots`, in `version:`. */
function pnpmDependencyProblem(entry: PnpmLine): string | undefined {
  const [map = ''] = entry.path;
  const nested = PNPM_ENTRY_MAPS.includes(map)
    ? undefined
    : entry.children.find((line) => line.path.at(-1) === 'version');
  if (isScalar(nested ?? entry)) return undefined;
  return `line ${String(entry.line)}: ${entry.path.join(' > ')} has no version`;
}

/** A line the walk reads as a map has no value of its own, except the empty map. */
const isNotMap = ({ path, value, block }: PnpmLine): boolean =>
  isPnpmMap(path) && (block || (value !== '' && value !== '{}'));

function pnpmShapeProblem(entry: PnpmLine): string | undefined {
  const { path, line } = entry;
  const [map = '', key = ''] = path;
  if (isNotMap(entry)) {
    return `line ${String(line)}: ${path.join(' > ')} is not a map`;
  }
  const isPackage = path.length === 2 && PNPM_ENTRY_MAPS.includes(map);
  if (isPackage && nodeOf(pnpmId(key), []).version === '') {
    return `line ${String(line)}: package key ${key} has no version`;
  }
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

/** A block of one document that has dependencies, and the sections whose edges are required. */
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
  const { nodes } = pnpmGraph(document);
  return firstProblem(pnpmSources(parseYaml(document)), ({ from, block, sections }) => {
    const edges = sections.flatMap((section) => child(block, section)?.children ?? []);
    return firstProblem(edges, (dependency) => {
      const version = child(dependency, 'version')?.value ?? dependency.value;
      const id = pnpmEdgeId(dependency.key, version);
      if (version.startsWith('link:') || nodes.has(id)) return undefined;
      return `document ${String(index + 1)}: ${from} depends on ${id}, which has no entry in packages or snapshots`;
    });
  });
}

export const pnpmGapProblem = (text: string): string | undefined =>
  firstProblem(pnpmDocuments(text), pnpmDocumentGap);
