import assert from 'node:assert/strict';
import { execPath } from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  NODE_ARGS,
  SHORT_SHA_LENGTH,
  git,
  linesOf,
  runProcess,
} from '@better-effect/tools-test-support/pr-frozen';
import type { ProcessResult, Repo, Variables } from '@better-effect/tools-test-support/pr-frozen';
import { redScopeSettingsOf } from '../../src/settings.ts';
import type { RedScopeSettings } from '../../src/settings.ts';

export const RED_SCOPE_SCRIPT = fileURLToPath(new URL('../../src/main.ts', import.meta.url));

export const CONFIG_FILE = fileURLToPath(
  new URL('../../../../../tools/config/red-scope/red-scope.json', import.meta.url),
);

export const GENERATED_FLAGS = 'linguist-generated=true generator=tool:nx gate=ci:sync:check';

export const GENERATED_ATTRIBUTES = `gen/** ${GENERATED_FLAGS}\n`;

export const GENERATED_FILE = 'gen/out.json';

export const ALLOW_FILE = 'tools/scripts/example-list.json';

export const NOT_CHECKED = 'no RED-SHA line: RED scope is not checked';

export const USAGE_LINE = 'usage: node main.ts --config <file> [<red-sha>]';

export const HINT_START = 'A stub belongs in ';

export const HINT_LINE =
  'A stub belongs in tools/scripts/*.ts, packages/*/src, packages/tools/*/src or ze-factory/<group>/<name>/src; a generated file needs generator= and gate= in .gitattributes on main; move any other file to GREEN, or ask for the plan to list it.';

export const UNKNOWN_SHA = '0123456789abcdef0123456789abcdef01234567';

export function headerLine(sha: string): string {
  return `RED scope (Q42, Q43): files outside RED scope since ${sha.slice(0, SHORT_SHA_LENGTH)}:`;
}

export function passedLine(sha: string): string {
  return `RED scope (Q42, Q43): all files changed since ${sha.slice(0, SHORT_SHA_LENGTH)} are in scope`;
}

export function skippedLine(count: number): string {
  return `RED scope (Q42, Q43): GREEN commits on the branch: ${String(count)}`;
}

export function repoSettings(): RedScopeSettings {
  const settings = redScopeSettingsOf(CONFIG_FILE);
  if (settings === undefined) assert.fail(`no settings in ${CONFIG_FILE}`);
  return settings;
}

export function runEntry(
  repo: Pick<Repo, 'cwd'>,
  args: readonly string[],
  variables: Variables = {},
): ProcessResult {
  return runProcess(execPath, [...NODE_ARGS, RED_SCOPE_SCRIPT, ...args], repo.cwd, {
    RED_SCOPE_BASE: 'main',
    ...variables,
  });
}

export function runRedScope(
  repo: Pick<Repo, 'cwd'>,
  args: readonly string[],
  variables: Variables = {},
): ProcessResult {
  return runEntry(repo, ['--config', CONFIG_FILE, ...args], variables);
}

export function listedFiles(result: ProcessResult): readonly string[] {
  const lines = linesOf(result.output);
  const start = lines.findIndex((line) => line.startsWith('RED scope (Q42, Q43): files outside'));
  const end = lines.findIndex((line) => line.startsWith(HINT_START));
  return start < 0 || end < start ? [] : lines.slice(start + 1, end);
}

export function headOf(repo: Pick<Repo, 'cwd'>): string {
  return git(repo.cwd, ['rev-parse', 'HEAD']);
}
