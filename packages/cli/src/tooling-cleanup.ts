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
export const TOOLING_BINARIES: Readonly<Record<string, readonly string[]>> = {
  '@effect/language-service': ['effect-language-service'],
  '@effect/build-utils': ['build-utils'],
  '@effect/docgen': ['docgen'],
};

/** One planned edit of a package.json script: the new command, or `undefined` to remove the script. */
export interface ScriptEdit {
  readonly name: string;
  readonly command: string | undefined;
}

const RUNNER_PREFIXES: readonly (readonly string[])[] = [
  ['npx'],
  ['bunx'],
  ['pnpm', 'exec'],
  ['pnpm', 'dlx'],
  ['npm', 'exec'],
  ['yarn', 'exec'],
  ['yarn'],
];

/** Operators other than `&&` that make a command line too risky to edit. */
const OTHER_OPERATORS = /\|\||[;|`\n]|\$\(|(?<!&)&(?!&)/;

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

/** Span to delete so that item `index` of a comma list disappears together with one comma. */
function spanOfItem(source: SourceFile, items: NodeArray<Node>, index: number): Span | undefined {
  const item = items[index];
  const previous = items[index - 1];
  const next = items[index + 1];
  if (item === undefined) return undefined;
  if (previous !== undefined) return { start: previous.end, end: item.end };
  if (next !== undefined) return { start: item.getStart(source), end: next.getStart(source) };
  return { start: item.getStart(source), end: item.end };
}

function pluginName(element: Node): string | undefined {
  if (!isObjectLiteralExpression(element)) return undefined;
  return stringOf(propertyNamed(element, 'name')?.initializer);
}

/** The next span to delete for a plugin whose name is in `names`, with those names; `undefined` when none is left. */
function nextRemoval(
  file: string,
  text: string,
  names: ReadonlySet<string>,
): { readonly span: Span; readonly names: readonly string[] } | undefined {
  const source = parseJsonText(file, text);
  const root = source.statements[0]?.expression;
  if (root === undefined || !isObjectLiteralExpression(root)) return undefined;
  const options = propertyNamed(root, 'compilerOptions')?.initializer;
  if (options === undefined || !isObjectLiteralExpression(options)) return undefined;
  const plugins = propertyNamed(options, 'plugins');
  const list = plugins?.initializer;
  if (plugins === undefined || list === undefined || !isArrayLiteralExpression(list))
    return undefined;
  const elements = list.elements;
  const hits = elements.flatMap((element, index) => {
    const name = pluginName(element);
    return name !== undefined && names.has(name) ? [{ index, name }] : [];
  });
  const first = hits[0];
  if (first === undefined) return undefined;
  if (hits.length === elements.length) {
    const span = spanOfItem(source, options.properties, options.properties.indexOf(plugins));
    return span === undefined ? undefined : { span, names: hits.map((hit) => hit.name) };
  }
  const span = spanOfItem(source, elements, first.index);
  return span === undefined ? undefined : { span, names: [first.name] };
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
    current = `${current.slice(0, found.span.start)}${current.slice(found.span.end)}`;
    removed.push(...found.names);
  }
  return { text: current, removed };
}
