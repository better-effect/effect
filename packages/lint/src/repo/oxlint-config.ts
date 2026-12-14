import path from 'node:path';
import { isRecord } from '@better-effect/kernel/guards';
import { TS } from '../catalogue/globs.ts';
import { PLUGIN_PREFIX, plugin } from '../presets.ts';
import type { RuleEntry } from '../presets.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { rootBlocks } from './repo-configs.ts';
import { sameFiles } from './rule-blocks.ts';
import type { HostBlock } from './rule-blocks.ts';
import { publicExportsOf } from './public-exports.ts';
import type { PublicExports } from './public-exports.ts';

const REPO_ROOT: string = Object.freeze(path.resolve(import.meta.dirname, '../../../..'));
const PUBLIC_EXPORTS = 'publicExports';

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
const JS_PLUGINS = Object.freeze([
  './tools/lint-local/plugin.ts',
  Object.freeze({ name: '@better-effect', specifier: '@better-effect/lint' }),
]);
const CATEGORIES = Object.freeze({ correctness: 'off' });
const ENVIRONMENTS = Object.freeze({ 'shared-node-browser': true });
const IGNORE_PATTERNS: readonly string[] = Object.freeze([
  '**/dist/**',
  '**/.work-*/**',
  '**/out-tsc/**',
  'ai-plans/**',
  'artifacts/**',
]);
export const OXLINT_OPTIONS = Object.freeze({
  reportUnusedDisableDirectives: 'error',
  respectEslintDisableDirectives: false,
});

function isTopLevel({ files }: HostBlock): boolean {
  return files === undefined || sameFiles(files, TS);
}

function declaredOptions(rule: YagniRule): readonly string[] {
  const schema = rule.meta?.schema;
  const first = Array.isArray(schema) ? schema[0] : undefined;
  return Object.keys(first?.properties ?? {});
}

function takesPublicExports(id: string): boolean {
  const prefix = `${PLUGIN_PREFIX}/`;
  if (!id.startsWith(prefix)) return false;
  const rule: YagniRule | undefined = plugin.rules[id.slice(prefix.length)];
  return rule !== undefined && declaredOptions(rule).includes(PUBLIC_EXPORTS);
}

function withPublicExports(entry: RuleEntry, publicExports: PublicExports): RuleEntry {
  const [level, options]: readonly unknown[] = Array.isArray(entry) ? entry : [entry];
  if (level !== 'error' && level !== 'warn') return entry;
  const given = isRecord(options) ? options : {};
  return [level, { ...given, [PUBLIC_EXPORTS]: publicExports }];
}

function rulesWithPublicExports(
  rules: Readonly<Record<string, RuleEntry>>,
  publicExports: PublicExports,
): Record<string, RuleEntry> {
  return Object.fromEntries(
    Object.entries(rules).map(([id, entry]) => [
      id,
      takesPublicExports(id) ? withPublicExports(entry, publicExports) : entry,
    ]),
  );
}

export function renderOxlintrc(): string {
  const blocks = rootBlocks('oxlint');
  const publicExports = publicExportsOf(REPO_ROOT);
  const rules = Object.fromEntries(
    blocks
      .filter(isTopLevel)
      .flatMap((entry) => Object.entries(rulesWithPublicExports(entry.rules, publicExports))),
  );
  const overrides = blocks
    .filter((entry) => !isTopLevel(entry))
    .map((entry) => ({
      files: entry.files,
      rules: rulesWithPublicExports(entry.rules, publicExports),
    }));
  return jsonText({
    $schema: SCHEMA,
    plugins: PLUGINS,
    jsPlugins: JS_PLUGINS,
    categories: CATEGORIES,
    env: ENVIRONMENTS,
    ignorePatterns: IGNORE_PATTERNS,
    options: OXLINT_OPTIONS,
    rules,
    overrides,
  });
}
