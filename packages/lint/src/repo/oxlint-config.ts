import { TS } from '../catalogue/globs.ts';
import { rootBlocks } from './repo-configs.ts';
import { sameFiles } from './rule-blocks.ts';
import type { HostBlock } from './rule-blocks.ts';

const PRINT_WIDTH = 100;
const STEP = '  ';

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

const SCHEMA = './node_modules/oxlint/configuration_schema.json';
const PLUGINS: readonly string[] = Object.freeze([
  'eslint',
  'typescript',
  'unicorn',
  'oxc',
  'import',
]);
const JS_PLUGINS: readonly string[] = Object.freeze(['./tools/lint-local/plugin.ts']);
const CATEGORIES = Object.freeze({ correctness: 'error' });
const ENVIRONMENTS = Object.freeze({ 'shared-node-browser': true });
const IGNORE_PATTERNS: readonly string[] = Object.freeze([
  '**/dist/**',
  '**/.work-*/**',
  '**/out-tsc/**',
  'ai-plans/**',
  'artifacts/**',
]);
const EXTENDS: readonly string[] = Object.freeze([
  './packages/lint/presets/oxlint/recommended.json',
]);

function isTopLevel({ files }: HostBlock): boolean {
  return files === undefined || sameFiles(files, TS);
}

export function renderOxlintrc(): string {
  const blocks = rootBlocks('oxlint');
  const rules = Object.fromEntries(
    blocks.filter(isTopLevel).flatMap((block) => Object.entries(block.rules)),
  );
  const overrides = blocks
    .filter((block) => !isTopLevel(block))
    .map((block) => ({ files: block.files, rules: block.rules }));
  return jsonText({
    $schema: SCHEMA,
    plugins: PLUGINS,
    jsPlugins: JS_PLUGINS,
    categories: CATEGORIES,
    env: ENVIRONMENTS,
    ignorePatterns: IGNORE_PATTERNS,
    rules,
    overrides,
    extends: EXTENDS,
  });
}
