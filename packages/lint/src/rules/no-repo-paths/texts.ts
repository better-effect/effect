import type { Node } from '@oxlint/plugins';
import { asRecord, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

const SEPARATOR = '/';

const RELATIVE_STEPS: ReadonlySet<string> = new Set(['.', '..']);

const HOSTED_FILE = Object.freeze(
  /https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/(?:blob|tree|raw)\/[^/\s]+\/([^/\s#?]+)\/[^\s]/u,
);

const NAME_CHARACTER = Object.freeze(/[\w.@-]/u);

const PATH_HOLDERS: ReadonlySet<string> = new Set(['path', 'posix', 'win32']);

const PATH_BUILDERS: ReadonlySet<string> = new Set(['join', 'resolve']);

const MODULE_HOLDERS: ReadonlySet<string> = new Set([
  'ImportDeclaration',
  'ExportNamedDeclaration',
  'ExportAllDeclaration',
  'ImportExpression',
  'TSExternalModuleReference',
  'TSImportType',
]);

function hostedFolderOf(text: string, folders: readonly string[]): string | undefined {
  let rest = text;
  for (let found = HOSTED_FILE.exec(rest); found !== null; found = HOSTED_FILE.exec(rest)) {
    const folder = found[1];
    if (folder !== undefined && folders.includes(folder)) return folder;
    rest = rest.slice(found.index + found[0].length);
  }
  return undefined;
}

export function repoFolderOf(text: string, folders: readonly string[]): string | undefined {
  const hosted = hostedFolderOf(text, folders);
  if (hosted !== undefined) return hosted;
  const segments = text.split(SEPARATOR);
  const first = segments.findIndex((segment) => !RELATIVE_STEPS.has(segment));
  if (first < 0 || first === segments.length - 1) return undefined;
  const folder = segments[first];
  return folder !== undefined && folders.includes(folder) ? folder : undefined;
}

export function repoFileOf(text: string, files: readonly string[]): string | undefined {
  const segments = text.split(SEPARATOR);
  const first = segments.findIndex((segment) => !RELATIVE_STEPS.has(segment));
  if (first < 0 || first !== segments.length - 1) return undefined;
  const name = segments[first];
  return name !== undefined && files.includes(name) ? name : undefined;
}

const WORD_EDGE: readonly [string, string] = Object.freeze(['\\b', ''] as const);
const ESCAPED_DOT: readonly [string, string] = Object.freeze(['\\.', '.'] as const);
const REGEX_ESCAPES: readonly (readonly [string, string])[] = Object.freeze([
  WORD_EDGE,
  ESCAPED_DOT,
]);

function plainRegex(text: string): string {
  let plain = text;
  for (const [escaped, bare] of REGEX_ESCAPES) plain = plain.split(escaped).join(bare);
  return plain;
}

function fileAt(text: string, file: string): boolean {
  for (let at = text.indexOf(file); at >= 0; at = text.indexOf(file, at + 1)) {
    const before = at === 0 ? undefined : text[at - 1];
    const after = text[at + file.length];
    const starts = before === undefined || (before !== SEPARATOR && !NAME_CHARACTER.test(before));
    if (starts && (after === undefined || !NAME_CHARACTER.test(after))) return true;
  }
  return false;
}

export function regexFileOf(text: string, files: readonly string[]): string | undefined {
  const plain = plainRegex(text);
  return files.find((file) => fileAt(plain, file));
}

export function isModuleSource(node: Node): boolean {
  const parent = parentOf(asRecord(node));
  return isRecord(parent) && MODULE_HOLDERS.has(String(parent['type']));
}

function cookedOf(quasi: unknown): string | undefined {
  const value = isRecord(quasi) ? quasi['value'] : undefined;
  const cooked = isRecord(value) ? value['cooked'] : undefined;
  return typeof cooked === 'string' ? cooked : undefined;
}

export function templateTexts(node: Node): readonly string[] {
  const quasis: unknown = asRecord(node)['quasis'];
  if (!Array.isArray(quasis)) return [];
  return quasis.flatMap((quasi: unknown, index: number) => {
    const cooked = cookedOf(quasi);
    if (cooked === undefined) return [];
    return [index > 0 && cooked.startsWith(SEPARATOR) ? cooked.slice(1) : cooked];
  });
}

const REGEX_MARKS: readonly string[] = Object.freeze(['\\', '(?']);

function patternText(pattern: string): string {
  const anchored = pattern.startsWith('^') ? pattern.slice(1) : pattern;
  return anchored.split('\\/').join(SEPARATOR);
}

export function regexText(node: Node): string | undefined {
  const regex: unknown = asRecord(node)['regex'];
  const pattern = isRecord(regex) ? regex['pattern'] : undefined;
  return typeof pattern === 'string' ? patternText(pattern) : undefined;
}

export function regexSourceOf(text: string): string | undefined {
  return REGEX_MARKS.some((mark) => text.includes(mark)) ? patternText(text) : undefined;
}

function segmentStartsAt(text: string, at: number): boolean {
  const before = at === 0 ? undefined : text[at - 1];
  return before === undefined || !NAME_CHARACTER.test(before);
}

function firstSegmentAt(text: string, folder: string): number | undefined {
  const needle = `${folder}${SEPARATOR}`;
  for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + 1)) {
    if (segmentStartsAt(text, at)) return at;
  }
  return undefined;
}

export function regexFolderOf(text: string, folders: readonly string[]): string | undefined {
  const hosted = hostedFolderOf(text, folders);
  if (hosted !== undefined) return hosted;
  const found = folders.flatMap((folder) => {
    const at = firstSegmentAt(text, folder);
    return at === undefined ? [] : [{ folder, at }];
  });
  return found.toSorted((left, right) => left.at - right.at)[0]?.folder;
}

function nameOf(node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  if (node['type'] === 'Identifier') {
    const name = node['name'];
    return typeof name === 'string' ? name : undefined;
  }
  return undefined;
}

function stringOf(node: unknown): string | undefined {
  if (!isRecord(node) || node['type'] !== 'Literal') return undefined;
  const value = node['value'];
  return typeof value === 'string' ? value : undefined;
}

function isPathBuilder(callee: unknown): boolean {
  if (PATH_BUILDERS.has(nameOf(callee) ?? '')) return true;
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return false;
  return (
    PATH_HOLDERS.has(nameOf(callee['object']) ?? '') &&
    PATH_BUILDERS.has(nameOf(callee['property']) ?? '')
  );
}

function joinedArray(callee: unknown, args: readonly unknown[]): NodeRecord | undefined {
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return undefined;
  if (nameOf(callee['property']) !== 'join' || stringOf(args[0]) !== SEPARATOR) return undefined;
  const array = callee['object'];
  return isRecord(array) && array['type'] === 'ArrayExpression' ? array : undefined;
}

function partsOf(elements: unknown, fallback: readonly unknown[]): readonly unknown[] {
  return Array.isArray(elements) ? elements : fallback;
}

export function builtFolder(node: Node, folders: readonly string[]): string | undefined {
  const call = asRecord(node);
  const args: unknown = call['arguments'];
  const list: readonly unknown[] = Array.isArray(args) ? args : [];
  const array = joinedArray(call['callee'], list);
  const elements: unknown = array === undefined ? undefined : array['elements'];
  const parts = partsOf(elements, isPathBuilder(call['callee']) ? list : []);
  const first = parts.map(stringOf).find((text) => text !== undefined);
  return first !== undefined && folders.includes(first) ? first : undefined;
}
