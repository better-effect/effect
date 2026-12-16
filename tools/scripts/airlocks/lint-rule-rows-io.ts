import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { airlock, causeOf, err, panic, run } from '@better-effect/core';
import type { Airlock, Result } from '@better-effect/core';
import { ESLint } from 'eslint';
import { configAt, repoLint } from '@better-effect/tools-lint-config';
import { gitSync } from '@better-effect/tools-io/git';
import { LintRuleRowsError } from '../lint-rule-rows-error.ts';
import { errorMessage } from '@better-effect/kernel/guards';
import { rowIdsOf } from '../lint-rule-rows.ts';

export const SOURCE_GLOBS: readonly string[] = Object.freeze(['packages/*.ts', 'tools/*.ts']);
export const OXLINT_BIN = 'node_modules/.bin/oxlint';
export const CATALOGUE_FILE = 'packages/lint/src/catalogue.ts';
export const BORROWED_FILE = 'tools/config/lint/borrowed.ts';
export const LINT_CONFIG_FILE = 'tools/config/lint/index.ts';
export const OUTPUT_LIMIT_BYTES = 16 * 1024 * 1024;

const door = (label: string): Airlock<LintRuleRowsError> =>
  airlock({
    classify: (thrown) => new LintRuleRowsError({ message: `${label}: ${errorMessage(thrown)}` }),
    retryOnError: false,
  });

const ESLINT_DOOR = door('eslint');
const OXLINT_DOOR = door('oxlint');
const ROWS_DOOR = door('rows');

type Read<A> = Promise<Result<A, LintRuleRowsError>>;

const moduleAt = async (cwd: string, file: string): Promise<unknown> =>
  import(pathToFileURL(path.join(cwd, file)).href);

const rootBlocksAt = async (cwd: string): Promise<unknown> => {
  const config = await configAt(path.join(cwd, LINT_CONFIG_FILE));
  return { rootBlocks: config === undefined ? undefined : repoLint(cwd, config).rootBlocks };
};

export async function eslintConfigs(cwd: string): Read<readonly unknown[]> {
  const listed = gitSync(cwd, ['ls-files', '-z', ...SOURCE_GLOBS]);
  if (listed.kind === 'failure') {
    return err(new LintRuleRowsError({ message: `eslint: ${listed.error.message}` }));
  }
  if (listed.kind !== 'ok') return panic(causeOf(listed));
  const files = listed.value.split('\0').filter((file) => file !== '');
  return run(
    ESLINT_DOOR(async () => {
      const eslint = new ESLint({ cwd });
      return Promise.all(
        files.map(async (file): Promise<unknown> => eslint.calculateConfigForFile(file)),
      );
    }),
  );
}

const oxlint = (cwd: string, args: readonly string[]): string =>
  execFileSync(path.join(cwd, OXLINT_BIN), [...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: OUTPUT_LIMIT_BYTES,
    stdio: ['ignore', 'pipe', 'inherit'],
  });

export async function oxlintPrintedConfig(cwd: string): Read<string> {
  return run(OXLINT_DOOR(async () => Promise.resolve(oxlint(cwd, ['--print-config']))));
}

export async function oxlintRuleList(cwd: string): Read<string> {
  return run(
    OXLINT_DOOR(async () => Promise.resolve(oxlint(cwd, ['--rules', '--format', 'json']))),
  );
}

export async function catalogueRowIds(cwd: string): Read<readonly string[]> {
  return run(
    ROWS_DOOR(async () =>
      rowIdsOf({
        catalogue: await moduleAt(cwd, CATALOGUE_FILE),
        borrowed: await moduleAt(cwd, BORROWED_FILE),
        rootBlocks: await rootBlocksAt(cwd),
      }),
    ),
  );
}
