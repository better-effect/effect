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

/** Command-line binaries of Effect tooling packages; a removed package takes its scripts and plugin entry with it. */
export const TOOLING_BINARIES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  '@effect/language-service': Object.freeze(['effect-language-service']),
  '@effect/build-utils': Object.freeze(['build-utils']),
  '@effect/docgen': Object.freeze(['docgen']),
});

/** One planned edit of a package.json script: the new command, or `undefined` to remove the script. */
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

/** Operators and quotes other than `&&` that make a command line too risky to edit. */
const OTHER_OPERATORS = Object.freeze(/\|\||[;|`"'\n]|\$\(|(?<!&)&(?!&)/);

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** True when the binary is the command of the segment, bare or behind a package runner. */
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

/** What to do with one script for the removed tooling binaries: nothing, an edit, or leave it and say why. */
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

/** True when `change` is a "left" note rather than an edit. */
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

/** Position of the first comma at or after `from`, skipping whitespace and comments; `undefined` when something else comes first. */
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

/** Index of the line start that holds `at`. */
function lineStart(text: string, at: number): number {
  return text.lastIndexOf('\n', at - 1) + 1;
}

/** End of the entry's own text: its comma when one follows on the same line, and a `//` comment after it. */
function entryEnd(text: string, itemEnd: number, hasComma: boolean): number {
  let end = itemEnd;
  const comma = /^[ \t]*,/.exec(text.slice(end));
  if (hasComma && comma !== null) end += comma[0].length;
  const comment = /^[ \t]*\/\/[^\n]*/.exec(text.slice(end));
  return comment === null ? end : end + comment[0].length;
}

/** Span that holds the entry on its own line(s), or on the line it shares: its comma and trailing `//` comment go with it, other entries' text stays. */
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

/** Spans to delete so that item `index` of a comma list disappears; the text around it, comments included, stays. */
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

/** Span of an entry that shares its line: up to the next entry, or back over the blanks before it when it is last. */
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

/** Object literal held by property `name` of `object`, when it is one. */
function objectOf(
  object: ObjectLiteralExpression,
  name: string,
): ObjectLiteralExpression | undefined {
  const value = propertyNamed(object, name)?.initializer;
  return value !== undefined && isObjectLiteralExpression(value) ? value : undefined;
}

/** The `compilerOptions.plugins` array of a tsconfig text, when it has one. */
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

/** The next span to delete for a plugin whose name is in `names`, with those names; `undefined` when none is left. */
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

/** The text without the spans (they do not overlap), cut from the end so earlier offsets stay valid. */
function cut(text: string, spans: readonly Span[]): string {
  return spans
    .toSorted((a, b) => b.start - a.start)
    .reduce((result, span) => `${result.slice(0, span.start)}${result.slice(span.end)}`, text);
}

/** Removes `compilerOptions.plugins` entries named in `names` from tsconfig text (comments and layout stay); returns the new text and the removed names. */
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
