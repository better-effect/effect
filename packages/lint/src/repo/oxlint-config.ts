import { TS } from '../catalogue/globs.ts';
import { jsonText } from './json-text.ts';
import { rootBlocks } from './repo-configs.ts';
import { sameFiles } from './rule-blocks.ts';
import type { HostBlock } from './rule-blocks.ts';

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
