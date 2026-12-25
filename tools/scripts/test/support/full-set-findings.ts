import { readFileSync } from 'node:fs';
import path from 'node:path';
import process, { argv } from 'node:process';
import { pathToFileURL } from 'node:url';
import { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import local from '../../../lint-local/local.plugin.ts';
import { pagePathsOf } from '../../changed-lint-pages.ts';
import { publicExportsOf } from '../../changed-lint-public.ts';
import { changedBlocks, changedSet } from '../../changed-lint-rules.ts';
import { isRecordOrArray as isRecord } from '@better-effect/kernel/guards';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const CONFIG_FILE = path.join(ROOT, 'eslint.config.ts');
const LINT_ENTRY = path.join(ROOT, 'packages/lint/src/lint.plugin.ts');
const MISSING_CONFIG = 'eslint.config.ts did not load';
const MISSING_LINT = 'packages/lint/src/lint.plugin.ts did not load';
const INLINE_DISABLE = 'inline disable';
const DIRECTIVE_NAMES: readonly string[] = [
  'eslint-disable',
  'oxlint-disable',
  'rslint-disable',
  '@ts-ignore',
  '@ts-expect-error',
  '@ts-nocheck',
];
const PARSE_ONLY: Linter.Config = {
  files: ['**/*.ts'],
  languageOptions: { parser: tseslint.parser },
};

function isConfigList(value: unknown): value is readonly Linter.Config[] {
  return Array.isArray(value) && value.every(isRecord);
}

function isPlugin(value: unknown): value is ESLint.Plugin {
  return isRecord(value) && isRecord(value['rules']);
}

function commentsOf(file: string): readonly string[] {
  const filename = path.resolve(ROOT, file);
  const linter = new Linter({ cwd: ROOT });
  const messages = linter.verify(readFileSync(filename, 'utf8'), PARSE_ONLY, { filename });
  if (messages.some(({ fatal }) => fatal === true)) return [];
  return linter
    .getSourceCode()
    .getAllComments()
    .map(({ value }) => value);
}

function hasDirective(file: string): boolean {
  return commentsOf(file).some((text) => DIRECTIVE_NAMES.some((name) => text.includes(name)));
}

async function findingsOf(files: readonly string[]): Promise<readonly string[]> {
  const loaded: unknown = await import(pathToFileURL(CONFIG_FILE).href);
  const base: unknown = Reflect.get(Object(loaded), 'default');
  if (!isConfigList(base)) return [MISSING_CONFIG];
  const entry: unknown = await import(pathToFileURL(LINT_ENTRY).href);
  const ours: unknown = Reflect.get(Object(entry), 'default');
  if (!isPlugin(ours) || !isPlugin(local)) return [MISSING_LINT];
  const eslint = new ESLint({
    cwd: ROOT,
    overrideConfigFile: true,
    overrideConfig: [
      ...base,
      ...changedSet({
        ours,
        local,
        blocks: await changedBlocks([]),
        publicExports: publicExportsOf(ROOT),
        pagePaths: pagePathsOf(ROOT),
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
