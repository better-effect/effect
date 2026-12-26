import { PLUGIN_PREFIX } from '@better-effect/lint';
import type { HostBlock } from '@better-effect/lint/internal';

const PRINT_WIDTH = 100;
const STEP = '  ';
const OWN_RULE_PREFIX = `${PLUGIN_PREFIX}/`;

function entriesOf(value: object): readonly (readonly [string, unknown])[] {
  return Object.entries(value);
}

function inline(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(inline).join(', ')}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value);
  const pairs = entriesOf(value).map(([key, child]) => `${JSON.stringify(key)}: ${inline(child)}`);
  return pairs.length === 0 ? '{}' : `{ ${pairs.join(', ')} }`;
}

interface Place {
  readonly indent: string;
  readonly head: string;
  readonly tail: string;
}

function block(open: string, close: string, lines: readonly string[], place: Place): string {
  const body = lines.join('\n');
  return `${place.indent}${place.head}${open}\n${body}\n${place.indent}${close}${place.tail}`;
}

function childrenOf(
  pairs: readonly (readonly [string, unknown])[],
  indent: string,
): readonly string[] {
  return pairs.map(([head, child], index) =>
    printed(child, {
      indent: `${indent}${STEP}`,
      head,
      tail: index === pairs.length - 1 ? '' : ',',
    }),
  );
}

function printed(value: unknown, place: Place): string {
  const flat = `${place.indent}${place.head}${inline(value)}${place.tail}`;
  if (typeof value !== 'object' || value === null) return flat;
  if (Array.isArray(value)) {
    if (flat.length <= PRINT_WIDTH) return flat;
    const items = value.map((child: unknown): readonly [string, unknown] => ['', child]);
    return block('[', ']', childrenOf(items, place.indent), place);
  }
  const members = entriesOf(value).map(([key, child]): readonly [string, unknown] => [
    `${JSON.stringify(key)}: `,
    child,
  ]);
  return members.length === 0 ? flat : block('{', '}', childrenOf(members, place.indent), place);
}

function jsonText(value: unknown): string {
  return `${printed(value, { indent: '', head: '', tail: '' })}\n`;
}

export interface OxlintStatics {
  readonly $schema: string;
  readonly plugins: readonly string[];
  readonly jsPlugins: readonly unknown[];
  readonly categories: Readonly<Record<string, string>>;
  readonly env: Readonly<Record<string, boolean>>;
  readonly ignorePatterns: readonly string[];
  readonly options: Readonly<Record<string, unknown>>;
}

function sameFiles(files: readonly string[] | undefined, topLevel: readonly string[]): boolean {
  return files === undefined || JSON.stringify(files) === JSON.stringify(topLevel);
}

function ownRulesFirst(rules: object): Readonly<Record<string, unknown>> {
  const entries = entriesOf(rules);
  const own = entries.filter(([id]) => id.startsWith(OWN_RULE_PREFIX));
  const others = entries.filter(([id]) => !id.startsWith(OWN_RULE_PREFIX));
  const sorted = own.toSorted(([left], [right]) => (left < right ? -1 : 1));
  return Object.fromEntries([...sorted, ...others]);
}

export function renderOxlintrc(
  blocks: readonly HostBlock[],
  statics: OxlintStatics,
  topLevel: readonly string[],
): string {
  const isTopLevel = ({ files }: HostBlock): boolean => sameFiles(files, topLevel);
  const rules = ownRulesFirst(
    Object.fromEntries(blocks.filter(isTopLevel).flatMap((entry) => Object.entries(entry.rules))),
  );
  const overrides = blocks
    .filter((entry) => !isTopLevel(entry))
    .map((entry) => ({ files: entry.files, rules: ownRulesFirst(entry.rules) }));
  return jsonText({ ...statics, rules, overrides });
}
