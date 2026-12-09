import {
  isArrayLiteralExpression,
  isObjectLiteralExpression,
  isPropertyAssignment,
  isStringLiteral,
  parseJsonText,
} from 'typescript';
import type {
  Node,
  NodeArray,
  ObjectLiteralExpression,
  PropertyAssignment,
  SourceFile,
} from 'typescript';
import type { ToolingChange } from './types.ts';

export const TOOLING_BINARIES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  '@effect/language-service': Object.freeze(['effect-language-service']),
  '@effect/build-utils': Object.freeze(['build-utils']),
  '@effect/docgen': Object.freeze(['docgen']),
});

export interface ScriptEdit {
  readonly name: string;
  readonly command: string | undefined;
}

const RUNNER_PREFIXES: readonly (readonly string[])[] = Object.freeze([
  Object.freeze(['npx']),
  Object.freeze(['bunx']),
  Object.freeze(['pnpm', 'exec']),
  Object.freeze(['pnpm', 'dlx']),
  Object.freeze(['npm', 'exec']),
  Object.freeze(['yarn', 'exec']),
  Object.freeze(['yarn']),
]);

const OTHER_OPERATORS: Readonly<RegExp> = Object.freeze(/\|\||[;|`"'\n]|\$\(|(?<!&)&(?!&)/);

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function callsBinary(segment: string, binaries: readonly string[]): boolean {
  const words = segment.trim().split(/\s+/);
  const starts = [[], ...RUNNER_PREFIXES].filter((prefix) =>
    prefix.every((word, index) => words[index] === word),
  );
  return starts.some((prefix) => {
    const word = words[prefix.length];
    return word !== undefined && binaries.includes(word);
  });
}

function mentionsBinary(text: string, binaries: readonly string[]): boolean {
  return binaries.some((name) =>
    new RegExp(`(^|[^\\w-])${escapeRegExp(name)}($|[^\\w-])`).test(text),
  );
}

export function planScript(
  name: string,
  command: string,
  binaries: readonly string[],
  packages: string,
): ScriptEdit | ToolingChange | undefined {
  if (!mentionsBinary(command, binaries)) return undefined;
  const left = (reason: string): ToolingChange => ({
    kind: 'script-left',
    file: 'package.json',
    name,
    before: command,
    reason: `${reason}; check it by hand`,
  });
  if (OTHER_OPERATORS.test(command)) {
    return left(`script mixes ${packages} with other shell operators`);
  }
  const segments = command.split('&&').map((segment) => segment.trim());
  const calls = segments.map((segment) => callsBinary(segment, binaries));
  const stray = segments.some(
    (segment, index) => calls[index] !== true && mentionsBinary(segment, binaries),
  );
  if (stray) return left(`script names the ${packages} binary outside of a command position`);
  const kept = segments.filter((_, index) => calls[index] !== true);
  return { name, command: kept.length === 0 ? undefined : kept.join(' && ') };
}

export function isNote(value: ScriptEdit | ToolingChange): value is ToolingChange {
  return 'kind' in value;
}

interface Span {
  readonly start: number;
  readonly end: number;
}

function stringOf(node: Node | undefined): string | undefined {
  return node !== undefined && isStringLiteral(node) ? node.text : undefined;
}

function propertyNamed(
  object: ObjectLiteralExpression,
  name: string,
): PropertyAssignment | undefined {
  return object.properties
    .filter(isPropertyAssignment)
    .find((property) => stringOf(property.name) === name);
}

function commaFrom(text: string, from: number): number | undefined {
  let at = from;
  while (at < text.length) {
    const rest = text.slice(at);
    const skip = /^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.exec(rest);
    if (skip === null) return rest.startsWith(',') ? at : undefined;
    at += skip[0].length;
  }
  return undefined;
}

function lineStart(text: string, at: number): number {
  return text.lastIndexOf('\n', at - 1) + 1;
}

function entryEnd(text: string, itemEnd: number, hasComma: boolean): number {
  let end = itemEnd;
  const comma = /^[ \t]*,/.exec(text.slice(end));
  if (hasComma && comma !== null) end += comma[0].length;
  const comment = /^[ \t]*\/\/[^\n]*/.exec(text.slice(end));
  return comment === null ? end : end + comment[0].length;
}

function entrySpan(
  text: string,
  item: { readonly start: number; readonly end: number },
  hasComma: boolean,
  nextStart: number | undefined,
): Span {
  const end = entryEnd(text, item.end, hasComma);
  const before = text.slice(lineStart(text, item.start), item.start);
  const after = /^[ \t]*(?:\r?\n|$)/.exec(text.slice(end));
  if (after !== null && /^[ \t]*$/.test(before)) {
    return { start: lineStart(text, item.start), end: end + after[0].length };
  }
  return sameLineSpan(text, item.start, end, nextStart);
}

function spansOfItem(
  source: SourceFile,
  items: NodeArray<Node>,
  index: number,
): readonly Span[] | undefined {
  const item = items[index];
  if (item === undefined) return undefined;
  const previous = items[index - 1];
  const next = items[index + 1];
  const hasComma = next !== undefined || items.hasTrailingComma;
  const own = entrySpan(
    source.text,
    { start: item.getStart(source), end: item.end },
    hasComma,
    next?.getStart(source),
  );
  const comma =
    hasComma || previous === undefined ? undefined : commaFrom(source.text, previous.end);
  return comma === undefined ? [own] : [{ start: comma, end: comma + 1 }, own];
}

function sameLineSpan(
  text: string,
  start: number,
  end: number,
  nextStart: number | undefined,
): Span {
  if (nextStart !== undefined) {
    const blanks = /^[ \t]*/.exec(text.slice(end))?.[0].length ?? 0;
    return { start, end: Math.min(end + blanks, nextStart) };
  }
  return { start: start - (/[ \t]*$/.exec(text.slice(0, start))?.[0].length ?? 0), end };
}

function pluginName(element: Node): string | undefined {
  if (!isObjectLiteralExpression(element)) return undefined;
  return stringOf(propertyNamed(element, 'name')?.initializer);
}

interface PluginList {
  readonly source: SourceFile;
  readonly options: ObjectLiteralExpression;
  readonly property: PropertyAssignment;
  readonly elements: NodeArray<Node>;
}

function objectOf(
  object: ObjectLiteralExpression,
  name: string,
): ObjectLiteralExpression | undefined {
  const value = propertyNamed(object, name)?.initializer;
  return value !== undefined && isObjectLiteralExpression(value) ? value : undefined;
}

function pluginList(file: string, text: string): PluginList | undefined {
  const source = parseJsonText(file, text);
  const root = source.statements[0]?.expression;
  const options =
    root !== undefined && isObjectLiteralExpression(root)
      ? objectOf(root, 'compilerOptions')
      : undefined;
  const property = options === undefined ? undefined : propertyNamed(options, 'plugins');
  const list = property?.initializer;
  if (options === undefined || property === undefined) return undefined;
  if (list === undefined || !isArrayLiteralExpression(list)) return undefined;
  return { source, options, property, elements: list.elements };
}

function nextRemoval(
  file: string,
  text: string,
  names: ReadonlySet<string>,
): { readonly spans: readonly Span[]; readonly names: readonly string[] } | undefined {
  const found = pluginList(file, text);
  if (found === undefined) return undefined;
  const { source, options, property, elements } = found;
  const hits = elements.flatMap((element, index) => {
    const name = pluginName(element);
    return name !== undefined && names.has(name) ? [{ index, name }] : [];
  });
  const first = hits[0];
  if (first === undefined) return undefined;
  const whole = hits.length === elements.length;
  const spans = whole
    ? spansOfItem(source, options.properties, options.properties.indexOf(property))
    : spansOfItem(source, elements, first.index);
  return spans === undefined
    ? undefined
    : { spans, names: whole ? hits.map((hit) => hit.name) : [first.name] };
}

function cut(text: string, spans: readonly Span[]): string {
  return spans
    .toSorted((a, b) => b.start - a.start)
    .reduce((result, span) => `${result.slice(0, span.start)}${result.slice(span.end)}`, text);
}

export function removeTsconfigPlugins(
  file: string,
  text: string,
  names: ReadonlySet<string>,
): { readonly text: string; readonly removed: readonly string[] } {
  let current = text;
  const removed: string[] = [];
  for (let guard = 0; guard < 100; guard += 1) {
    const found = nextRemoval(file, current, names);
    if (found === undefined) break;
    current = cut(current, found.spans);
    removed.push(...found.names);
  }
  return { text: current, removed };
}
