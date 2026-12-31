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

export const RED_SCOPE_SCRIPT = fileURLToPath(new URL('../../check-red-scope.ts', import.meta.url));

export const GENERATED_FLAGS = 'linguist-generated=true generator=tool:nx gate=ci:sync:check';

export const GENERATED_ATTRIBUTES = `gen/** ${GENERATED_FLAGS}\n`;

export const GENERATED_FILE = 'gen/out.json';

export const ALLOW_FILE = 'tools/scripts/example-list.json';

export const NOT_CHECKED = 'no RED-SHA line: RED scope is not checked';

export const USAGE_LINE =
  'usage: node --conditions=@better-effect/source tools/scripts/check-red-scope.ts [<red-sha>]';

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

export function untypedLine(sha: string, title: string): string {
  return `RED scope (DL-611): GREEN commit with no conventional type: ${sha} ${JSON.stringify(title)}`;
}

export function runRedScope(
  repo: Pick<Repo, 'cwd'>,
  args: readonly string[],
  variables: Variables = {},
): ProcessResult {
  return runProcess(execPath, [...NODE_ARGS, RED_SCOPE_SCRIPT, ...args], repo.cwd, {
    RED_SCOPE_BASE: 'main',
    ...variables,
  });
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
