import { readFileSync } from 'node:fs';
import path from 'node:path';
import process, { argv } from 'node:process';
import { pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import local from '../../../lint-local/plugin.ts';
import { publicExportsOf } from '../../changed-lint-public.ts';
import { changedSet } from '../../changed-lint-rules.ts';
import type { ChangedBlock, RepoRow } from '../../changed-lint-rules.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const CONFIG_FILE = path.join(ROOT, 'eslint.config.ts');
const LINT_ENTRY = path.join(ROOT, 'packages/lint/src/index.ts');
const BLOCKS_ENTRY = path.join(ROOT, 'packages/lint/src/repo/changed-blocks.ts');
const MISSING_CONFIG = 'eslint.config.ts did not load';
const MISSING_LINT = 'packages/lint/src/index.ts did not load';
const MISSING_BLOCKS = 'packages/lint/src/repo/changed-blocks.ts did not load';
const INLINE_DISABLE = 'inline disable';
const DIRECTIVE_NAMES: readonly string[] = [
  ['eslint', 'disable'].join('-'),
  ['oxlint', 'disable'].join('-'),
  ['rslint', 'disable'].join('-'),
  ['@ts', 'ignore'].join('-'),
  ['@ts', 'expect-error'].join('-'),
  ['@ts', 'nocheck'].join('-'),
];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

function isConfigList(value: unknown): value is readonly Linter.Config[] {
  return Array.isArray(value) && value.every(isRecord);
}

function isPlugin(value: unknown): value is ESLint.Plugin {
  return isRecord(value) && isRecord(value['rules']);
}

type BlockBuilder = (rows: readonly RepoRow[]) => readonly ChangedBlock[];

function isBlockBuilder(value: unknown): value is BlockBuilder {
  return typeof value === 'function';
}

function hasDirective(file: string): boolean {
  const text = readFileSync(path.resolve(ROOT, file), 'utf8');
  return DIRECTIVE_NAMES.some((name) => text.includes(name));
}

async function findingsOf(files: readonly string[]): Promise<readonly string[]> {
  const loaded: unknown = await import(pathToFileURL(CONFIG_FILE).href);
  const base: unknown = Reflect.get(Object(loaded), 'default');
  if (!isConfigList(base)) return [MISSING_CONFIG];
  const entry: unknown = await import(pathToFileURL(LINT_ENTRY).href);
  const ours: unknown = Reflect.get(Object(entry), 'plugin');
  if (!isPlugin(ours) || !isPlugin(local)) return [MISSING_LINT];
  const changed: unknown = await import(pathToFileURL(BLOCKS_ENTRY).href);
  const build: unknown = Reflect.get(Object(changed), 'changedBlocks');
  if (!isBlockBuilder(build)) return [MISSING_BLOCKS];
  const eslint = new ESLint({
    cwd: ROOT,
    overrideConfigFile: true,
    overrideConfig: [
      ...base,
      ...changedSet({
        ours,
        local,
        blocks: build([]),
        publicExports: publicExportsOf(ROOT),
      }),
    ],
  });
  const results = await eslint.lintFiles([...files]);
  const found = results.flatMap(({ filePath, messages }) =>
    messages.map(
      ({ line, column, ruleId }) =>
        `${path.relative(ROOT, filePath)}:${String(line)}:${String(column)} ${ruleId ?? 'parse'}`,
    ),
  );
  const directives = files.filter(hasDirective).map((file) => `${file} ${INLINE_DISABLE}`);
  return [...found, ...directives];
}

process.stdout.write(`${JSON.stringify(await findingsOf(argv.slice(2)))}\n`);
