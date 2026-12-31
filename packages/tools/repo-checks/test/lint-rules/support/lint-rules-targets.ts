import path from 'node:path';
import type { ModuleStateSettings } from '@better-effect/tools-lint-rules/module-state-report';
import { flagValue, flagValues, nxRunArgs, REPOSITORY_ROOT } from '../../../src/index.ts';

const PACKAGE = 'packages/tools/lint-rules';
const QUOTES = /^'|'$/gu;

const argsOf = (target: string): readonly string[] =>
  nxRunArgs(PACKAGE, target).map((word) => word.replaceAll(QUOTES, ''));

export const ROWS_ARGS: readonly string[] = argsOf('rows');

const MODULE_STATE_TARGET_ARGS = argsOf('module-state');

export const MODULE_STATE_SETTINGS: ModuleStateSettings = {
  plugin: path.join(REPOSITORY_ROOT, flagValue(MODULE_STATE_TARGET_ARGS, '--plugin')),
  glob: flagValue(MODULE_STATE_TARGET_ARGS, '--glob'),
  ignores: flagValues(MODULE_STATE_TARGET_ARGS, '--ignore'),
  publicExports: flagValues(MODULE_STATE_TARGET_ARGS, '--public-exports')
    .map((file) => path.join(REPOSITORY_ROOT, file))
    .join(''),
};

export const MODULE_STATE_ARGS: readonly string[] = [
  '--plugin',
  MODULE_STATE_SETTINGS.plugin,
  '--glob',
  MODULE_STATE_SETTINGS.glob,
  ...MODULE_STATE_SETTINGS.ignores.flatMap((pattern) => ['--ignore', pattern]),
  ...flagValues(MODULE_STATE_TARGET_ARGS, '--public-exports').flatMap((file) => [
    '--public-exports',
    path.join(REPOSITORY_ROOT, file),
  ]),
];

const PAGE_FLAGS: readonly string[] = ['--catalogue', '--config', '--page'];
const PAGE_TARGET_ARGS = argsOf('rules-page');

export const PAGE_ARGS: readonly string[] = [
  '--root',
  REPOSITORY_ROOT,
  ...PAGE_FLAGS.flatMap((flag) => [flag, flagValue(PAGE_TARGET_ARGS, flag)]),
];
