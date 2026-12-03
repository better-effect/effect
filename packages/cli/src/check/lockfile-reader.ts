// A lockfile reader that fails closed (owner decision Q45): it returns Effect packages only for a text
// it can positively read, so an empty result never means "could not read". It checks exactly the
// structure the walk of `lockfile.ts` reads, then that every required dependency edge reaches an entry.
// Supported: pnpm `lockfileVersion` 5, 6 and 9 (one or more documents, block text included), npm
// `lockfileVersion` 1 (nested at most `MAX_NPM_NESTING` deep), 2 and 3, yarn classic and yarn berry
// with `__metadata` versions 4 to 8.
import {
  child,
  DEP_SECTIONS,
  effectChainItems,
  isDocumentMarker,
  isRecord,
  LOCKFILES,
  MODULES,
  nodeOf,
  npmResolve,
  parseYaml,
  parseYarnBlocks,
  pnpmDocuments,
  pnpmEdgeId,
  pnpmGraph,
  pnpmId,
  splitMapping,
  yarnDepTarget,
  yarnDescriptors,
  yarnToken,
} from './lockfile.ts';
import type { EffectChain, YamlNode } from './lockfile.ts';

/** The Effect packages of a lockfile the reader understands, or why it cannot read the file. */
export type LockfileEffects =
  | { readonly kind: 'ok'; readonly items: readonly EffectChain[] }
  | { readonly kind: 'invalid'; readonly reason: string };

/** The deepest nesting of npm v1 `dependencies` the reader accepts. */
export const MAX_NPM_NESTING = 256;

const NPM_VERSIONS: readonly unknown[] = [1, 2, 3];
const PNPM_MAJORS: readonly string[] = ['5', '6', '9'];
const YARN_METADATA_VERSIONS: readonly string[] = ['4', '5', '6', '7', '8'];
const YARN_CLASSIC_HEADER = '# yarn lockfile v1';
const YARN_METADATA = '__metadata';
const YARN_INDENTS: readonly number[] = [0, 2, 4, 6];

/** The importer sections of pnpm's own document, which lists what pnpm itself needs (#905). */
const PNPM_BOOT_SECTIONS: readonly string[] = ['configDependencies', 'packageManagerDependencies'];
const PNPM_ENTRY_MAPS: readonly string[] = ['packages', 'snapshots'];
const PNPM_OPTIONAL = 'optionalDependencies';
/** A mapping line that opens a block scalar; the deeper lines after it are its text. */
const PNPM_BLOCK_HEADER = /: [|>][1-9+-]{0,2}$/;

/** The first problem that `check` finds, in the order of the items. */
function firstProblem<Item>(
  items: Iterable<Item>,
  check: (item: Item, index: number) => string | undefined,
): string | undefined {
  let index = 0;
  for (const item of items) {
    const problem = check(item, index);
    if (problem !== undefined) return problem;
    index += 1;
  }
  return undefined;
}

const indentOf = (line: string): number => line.length - line.trimStart().length;

/** Checks a line with content: blank lines and comments hold nothing, and a tab indent is refused. */
function onContent<Found>(
  raw: string,
  line: number,
  check: (body: string, indent: number) => Found,
): Found | string | undefined {
  const body = raw.trim();
  if (body === '' || body.startsWith('#')) return undefined;
  const indent = indentOf(raw);
  if (raw.slice(0, indent).includes('\t')) return `line ${String(line)} is indented with a tab`;
  return check(body, indent);
}

// ---- package-lock.json ----

function parseJson(text: string): { readonly value: unknown } | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return { value };
  } catch {
    return undefined;
  }
}

const npmAt = (path: string): string => `"packages" entry ${path === '' ? '""' : path}`;

function npmV1EntryProblem(at: string, entry: unknown): string | undefined {
  if (!isRecord(entry)) return `"dependencies" entry ${at} is not an object`;
  if (typeof entry['version'] !== 'string') return `"dependencies" entry ${at} has no version`;
  const nested = entry['dependencies'];
  if (nested === undefined || isRecord(nested)) return undefined;
  return `"dependencies" entry ${at}: dependencies is not an object`;
}

/** Walks the nesting with a list of open maps, so that no depth of input can overflow the stack. */
function npmV1Problem(lock: Readonly<Record<string, unknown>>): string | undefined {
  if (lock['packages'] !== undefined) {
    return 'lockfileVersion 1 has "packages", which only versions 2 and 3 have';
  }
  const top = lock['dependencies'] ?? {};
  if (!isRecord(top)) return '"dependencies" is not an object';
  const open = [{ map: top, path: [] as readonly string[] }];
  for (const { map, path } of open) {
    if (path.length >= MAX_NPM_NESTING) {
      return `"dependencies" nest deeper than ${String(MAX_NPM_NESTING)} levels`;
    }
    for (const [name, entry] of Object.entries(map)) {
      const at = [...path, name];
      const problem = npmV1EntryProblem(at.join(' > '), entry);
      if (problem !== undefined) return problem;
      const nested = isRecord(entry) ? entry['dependencies'] : undefined;
      if (isRecord(nested)) open.push({ map: nested, path: at });
    }
  }
  return undefined;
}

function npmFieldProblem(at: string, field: string, deps: unknown): string | undefined {
  if (deps === undefined) return undefined;
  if (!isRecord(deps)) return `${at}: ${field} is not an object`;
  const bad = Object.keys(deps).find((name) => typeof deps[name] !== 'string');
  return bad === undefined ? undefined : `${at}: ${field} entry ${bad} is not a string`;
}

function npmEntryProblem(path: string, entry: unknown): string | undefined {
  const at = npmAt(path);
  if (!isRecord(entry)) return `${at} is not an object`;
  const installed = path.includes(MODULES) && entry['link'] !== true;
  if (installed && typeof entry['version'] !== 'string') return `${at} has no version`;
  const name = entry['name'];
  if (name !== undefined && typeof name !== 'string') return `${at}: name is not a string`;
  return firstProblem([...DEP_SECTIONS, 'peerDependencies'], (field) =>
    npmFieldProblem(at, field, entry[field]),
  );
}

function npmProblem(text: string): string | undefined {
  const parsed = parseJson(text);
  if (parsed === undefined) return 'not valid JSON';
  const lock = parsed.value;
  if (!isRecord(lock)) return 'the top level is not an object';
  const version = lock['lockfileVersion'];
  if (version === undefined) return 'no lockfileVersion';
  if (!NPM_VERSIONS.includes(version)) {
    return `lockfileVersion ${JSON.stringify(version)} is not supported (1, 2 or 3)`;
  }
  if (version === 1) return npmV1Problem(lock);
  const packages = lock['packages'];
  if (packages === undefined) return '"packages" is missing';
  if (!isRecord(packages)) return '"packages" is not an object';
  return firstProblem(Object.entries(packages), ([path, entry]) => npmEntryProblem(path, entry));
}

/** A link ends at a concrete package entry. */
function npmLinkProblem(
  packages: Readonly<Record<string, unknown>>,
  at: string,
  target: unknown,
): string | undefined {
  if (typeof target !== 'string') return `${at} is a link without a resolved path`;
  if (!Object.hasOwn(packages, target)) return `${at} links to ${target}, which has no entry`;
  const entry = packages[target];
  if (!isRecord(entry) || entry['link'] !== true) return undefined;
  return `${at} links to ${target}, which is itself a link`;
}

/** Every required dependency resolves; `devDependencies` are written for the project's own folders. */
function npmEdgeProblem(
  packages: Readonly<Record<string, unknown>>,
  path: string,
  entry: Readonly<Record<string, unknown>>,
): string | undefined {
  const fields = path.includes(MODULES) ? ['dependencies'] : ['dependencies', 'devDependencies'];
  const names = fields.flatMap((field) => {
    const deps = entry[field];
    return isRecord(deps) ? Object.keys(deps) : [];
  });
  return firstProblem(names, (name) => {
    const target = npmResolve(packages, path, name);
    if (Object.hasOwn(packages, target)) return undefined;
    return `${npmAt(path)} depends on ${name}, which resolves to no entry (${target})`;
  });
}

function npmGapProblem(text: string): string | undefined {
  const lock = parseJson(text)?.value;
  const packages = isRecord(lock) ? lock['packages'] : undefined;
  if (!isRecord(packages)) return undefined;
  return firstProblem(Object.entries(packages), ([path, entry]) => {
    if (!isRecord(entry)) return undefined;
    if (entry['link'] === true) return npmLinkProblem(packages, npmAt(path), entry['resolved']);
    return npmEdgeProblem(packages, path, entry);
  });
}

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

function pnpmProblem(text: string): string | undefined {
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
  const required = DEP_SECTIONS.filter((section) => section !== PNPM_OPTIONAL);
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

const pnpmGapProblem = (text: string): string | undefined =>
  firstProblem(pnpmDocuments(text), pnpmDocumentGap);

// ---- yarn.lock ----

/** Where the line pass stands: the open block, its open key at indent 2, and a sub-header at 4. */
interface YarnScope {
  readonly classic: boolean;
  block: boolean;
  key: string | undefined;
  section: boolean;
  sub: boolean;
}

const isYarnDependencies = (key: string): boolean =>
  key === 'dependencies' || key === PNPM_OPTIONAL;

/** Whether the text after a key is a value: classic `<key> <value>`, berry `<key>: <value>`. */
function hasYarnValue(rest: string, classic: boolean): boolean {
  const separated = classic ? /^\s/.test(rest) : /^:\s/.test(rest);
  const value = rest.replace(/^:?\s*/, '').trim();
  return separated && value !== '' && value !== '""' && value !== "''";
}

function yarnHeaderProblem(scope: YarnScope, body: string, line: number): string | undefined {
  if (!body.endsWith(':')) return `line ${String(line)} is not a block header: ${body}`;
  Object.assign(scope, { block: true, key: undefined, section: false, sub: false });
  const descriptors = yarnDescriptors(body);
  if (descriptors[0] === YARN_METADATA) return undefined;
  const bare = descriptors.find((descriptor) => descriptor.indexOf('@', 1) < 0);
  return bare === undefined ? undefined : `block ${bare} is not a package descriptor (name@range)`;
}

function yarnKeyProblem(scope: YarnScope, body: string, line: number): string | undefined {
  const { token, rest } = yarnToken(body);
  const section = rest.trim() === ':';
  Object.assign(scope, { key: token, section, sub: false });
  if (section) return undefined;
  if (isYarnDependencies(token)) return `line ${String(line)}: ${token} is not a section`;
  return hasYarnValue(rest, scope.classic)
    ? undefined
    : `line ${String(line)} is not a field: ${body}`;
}

function yarnEntryProblem(scope: YarnScope, body: string, line: number): string | undefined {
  const { key } = scope;
  if (key === undefined) return `line ${String(line)} has unexpected indentation`;
  if (!scope.section) {
    return `line ${String(line)} is indented under ${key}, which is not a section`;
  }
  const { token, rest } = yarnToken(body);
  const entry = token !== '' && hasYarnValue(rest, scope.classic);
  if (isYarnDependencies(key)) {
    return entry ? undefined : `line ${String(line)} is not a dependency entry: ${body}`;
  }
  scope.sub = rest.trim() === ':';
  return entry || scope.sub ? undefined : `line ${String(line)} is not a field: ${body}`;
}

function yarnIndentProblem(
  scope: YarnScope,
  body: string,
  indent: number,
  line: number,
): string | undefined {
  if (!YARN_INDENTS.includes(indent)) return `line ${String(line)} has unexpected indentation`;
  if (indent === 0) return yarnHeaderProblem(scope, body, line);
  if (!scope.block) return `line ${String(line)} is indented but belongs to no block`;
  if (indent === 2) return yarnKeyProblem(scope, body, line);
  if (indent === 4) return yarnEntryProblem(scope, body, line);
  return scope.sub ? undefined : `line ${String(line)} has unexpected indentation`;
}

const yarnLineProblem = (scope: YarnScope, raw: string, line: number): string | undefined =>
  onContent(raw, line, (body, indent) => yarnIndentProblem(scope, body, indent, line));

/** Positive evidence of the format: the classic header line, or a supported `__metadata` block. */
function yarnMetadataProblem(text: string): string | undefined {
  const metadata = parseYarnBlocks(text).find((block) => block.descriptors[0] === YARN_METADATA);
  if (metadata === undefined) return 'neither a yarn v1 header nor __metadata';
  if (metadata.version === '') return '__metadata has no version';
  if (YARN_METADATA_VERSIONS.includes(metadata.version)) return undefined;
  return `__metadata version ${metadata.version} is not supported (4 to 8)`;
}

function yarnProblem(text: string): string | undefined {
  const lines = text.split(/\r?\n/);
  const classic = lines.some((line) => line.trim() === YARN_CLASSIC_HEADER);
  const unsupported = classic ? undefined : yarnMetadataProblem(text);
  if (unsupported !== undefined) return unsupported;
  const scope: YarnScope = { classic, block: false, key: undefined, section: false, sub: false };
  const problem = firstProblem(lines, (raw, index) => yarnLineProblem(scope, raw, index + 1));
  if (problem !== undefined) return problem;
  return firstProblem(parseYarnBlocks(text), ({ descriptors, version }) => {
    const [first = ''] = descriptors;
    return first === YARN_METADATA || version !== '' ? undefined : `block ${first} has no version`;
  });
}

function yarnGapProblem(text: string): string | undefined {
  const blocks = parseYarnBlocks(text);
  const byDescriptor = new Map(
    blocks.flatMap(({ descriptors }) =>
      descriptors.map((descriptor) => [descriptor, descriptors[0] ?? ''] as const),
    ),
  );
  return firstProblem(blocks, ({ descriptors, deps }) => {
    const gap = deps.find((dep) => !dep.optional && yarnDepTarget(byDescriptor, dep) === undefined);
    if (gap === undefined) return undefined;
    return `block ${descriptors[0] ?? ''} depends on ${gap.name}@${gap.range}, which no block provides`;
  });
}

// ---- the reader ----

/** The structure check of one format, and the completeness check that runs only after it passed. */
interface Format {
  readonly structure: (text: string) => string | undefined;
  readonly gap: (text: string) => string | undefined;
}

const FORMATS: ReadonlyMap<string, Format> = new Map([
  ['pnpm-lock.yaml', { structure: pnpmProblem, gap: pnpmGapProblem }],
  ['package-lock.json', { structure: npmProblem, gap: npmGapProblem }],
  ['yarn.lock', { structure: yarnProblem, gap: yarnGapProblem }],
]);

const invalid = (reason: string): LockfileEffects => ({ kind: 'invalid', reason });

/** Reads one lockfile and never reports a file it cannot read as free of Effect packages. */
export function readLockfileEffects(file: string, text: string): LockfileEffects {
  const format = FORMATS.get(file);
  if (format === undefined) {
    return invalid(`${file} is not a lockfile this reader knows (${LOCKFILES.join(', ')})`);
  }
  if (text.trim() === '') return invalid('the file is empty');
  const problem = format.structure(text) ?? format.gap(text);
  if (problem !== undefined) return invalid(problem);
  return { kind: 'ok', items: effectChainItems(file, text) };
}
