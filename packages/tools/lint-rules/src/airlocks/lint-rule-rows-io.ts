import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { airlock, causeOf, err, panic, run } from '@better-effect/core';
import type { Airlock, Result } from '@better-effect/core';
import { ESLint } from 'eslint';
import { configAt, repoLint } from '@better-effect/tools-lint-config';
import { gitSync } from '@better-effect/tools-io/git';
import { errorMessage } from '@better-effect/kernel/guards';
import { LintRuleRowsError } from '../lint-rule-rows-error.ts';
import { rowIdsOf } from '../lint-rule-rows.ts';
import type { RowFiles } from '../lint-rule-rows.ts';

export const OXLINT_BIN = 'node_modules/.bin/oxlint';
export const OUTPUT_LIMIT_BYTES: number = 16 * 1024 * 1024;

const door = (label: string): Airlock<LintRuleRowsError> =>
  airlock({
    classify: (thrown) => new LintRuleRowsError({ message: `${label}: ${errorMessage(thrown)}` }),
    retryOnError: false,
  });

const ESLINT_DOOR = Object.freeze(door('eslint'));
const OXLINT_DOOR = Object.freeze(door('oxlint'));
const ROWS_DOOR = Object.freeze(door('rows'));

type Read<A> = Promise<Result<A, LintRuleRowsError>>;

export async function eslintConfigs(
  cwd: string,
  patterns: readonly string[],
): Read<readonly unknown[]> {
  const listed = gitSync(cwd, ['ls-files', '-z', ...patterns]);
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

async function runOxlint(cwd: string, args: readonly string[]): Read<string> {
  return run(
    OXLINT_DOOR(async () =>
      Promise.resolve(
        execFileSync(path.join(cwd, OXLINT_BIN), [...args], {
          cwd,
          encoding: 'utf8',
          maxBuffer: OUTPUT_LIMIT_BYTES,
          stdio: ['ignore', 'pipe', 'inherit'],
        }),
      ),
    ),
  );
}

export async function oxlintPrintedConfig(cwd: string): Read<string> {
  return await runOxlint(cwd, ['--print-config']);
}

export async function oxlintRuleList(cwd: string): Read<string> {
  return await runOxlint(cwd, ['--rules', '--format', 'json']);
}

export async function catalogueRowIds(cwd: string, files: RowFiles): Read<readonly string[]> {
  return run(
    ROWS_DOOR(async () => {
      const moduleAt = async (file: string): Promise<unknown> =>
        import(pathToFileURL(path.join(cwd, file)).href);
      const config = await configAt(path.join(cwd, files.config));
      return rowIdsOf({
        catalogue: await moduleAt(files.catalogue),
        borrowed: await moduleAt(files.rows),
        rootBlocks: {
          rootBlocks: config === undefined ? undefined : repoLint(cwd, config).rootBlocks,
        },
      });
    }),
  );
}
