import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { airlock, run } from '@better-effect/core';
import type { Airlock, Result } from '@better-effect/core';
import { ESLint } from 'eslint';
import { LintRuleRowsError } from '../lint-rule-rows-error.ts';

export const SOURCE_GLOBS: readonly string[] = Object.freeze(['packages/*.ts', 'tools/*.ts']);
export const OXLINT_BIN = 'node_modules/.bin/oxlint';
export const RSLINT_CONFIG = 'rslint.config.ts';
export const CATALOGUE_FILE = 'packages/lint/src/catalogue.ts';
export const BORROWED_FILE = 'packages/lint/src/catalogue/borrowed.ts';
export const ROOT_BLOCKS_FILE = 'packages/lint/src/repo/repo-configs.ts';
export const OUTPUT_LIMIT_BYTES = 16 * 1024 * 1024;

const ROW_HOSTS: readonly string[] = Object.freeze(['eslint', 'rslint', 'oxlint']);

const reasonOf = (thrown: unknown): string =>
  thrown instanceof Error ? thrown.message : String(thrown);

const reader: (label: string) => Airlock<LintRuleRowsError> = (label) =>
  airlock({
    classify: (thrown) => new LintRuleRowsError({ message: `${label}: ${reasonOf(thrown)}` }),
    retryOnError: false,
  });

export async function reading<A>(
  label: string,
  work: () => Promise<A>,
): Promise<Result<A, LintRuleRowsError>> {
  return run(reader(label)(async () => work()));
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

const memberOf = (value: unknown, key: string): unknown =>
  isRecord(value) ? value[key] : undefined;

const moduleAt = async (cwd: string, file: string): Promise<unknown> =>
  import(pathToFileURL(path.join(cwd, file)).href);

const trackedSources = (cwd: string): readonly string[] =>
  execFileSync('git', ['ls-files', '-z', ...SOURCE_GLOBS], {
    cwd,
    encoding: 'utf8',
    maxBuffer: OUTPUT_LIMIT_BYTES,
  })
    .split('\0')
    .filter((file) => file !== '');

export async function eslintConfigs(cwd: string): Promise<readonly unknown[]> {
  const eslint = new ESLint({ cwd });
  return Promise.all(
    trackedSources(cwd).map(async (file): Promise<unknown> => eslint.calculateConfigForFile(file)),
  );
}

export async function rslintEntries(cwd: string): Promise<unknown> {
  return memberOf(await moduleAt(cwd, RSLINT_CONFIG), 'default');
}

const oxlint = (cwd: string, args: readonly string[]): string =>
  execFileSync(path.join(cwd, OXLINT_BIN), [...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: OUTPUT_LIMIT_BYTES,
    stdio: ['ignore', 'pipe', 'inherit'],
  });

export async function oxlintPrintedConfig(cwd: string): Promise<string> {
  return Promise.resolve(oxlint(cwd, ['--print-config']));
}

export async function oxlintRuleList(cwd: string): Promise<string> {
  return Promise.resolve(oxlint(cwd, ['--rules', '--format', 'json']));
}

const idsOfRow = (row: unknown): readonly unknown[] => {
  const perHost = memberOf(row, 'ids');
  return [memberOf(row, 'id'), ...(isRecord(perHost) ? Object.values(perHost) : [])];
};

const idsOfBlocks = (rootBlocks: unknown): readonly string[] => {
  if (typeof rootBlocks !== 'function') return [];
  return ROW_HOSTS.flatMap((host) => listOf(Reflect.apply(rootBlocks, undefined, [host]))).flatMap(
    (block) => {
      const rules = memberOf(block, 'rules');
      return isRecord(rules) ? Object.keys(rules) : [];
    },
  );
};

export async function catalogueRowIds(cwd: string): Promise<readonly string[]> {
  const catalogue = listOf(memberOf(await moduleAt(cwd, CATALOGUE_FILE), 'CATALOGUE'));
  const borrowed = listOf(memberOf(await moduleAt(cwd, BORROWED_FILE), 'BORROWED_ROWS'));
  const rootBlocks = memberOf(await moduleAt(cwd, ROOT_BLOCKS_FILE), 'rootBlocks');
  const ids = [...catalogue, ...borrowed].flatMap(idsOfRow);
  return [...ids.filter((id) => typeof id === 'string'), ...idsOfBlocks(rootBlocks)];
}
