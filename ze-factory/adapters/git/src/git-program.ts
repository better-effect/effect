import path from 'node:path';
import { asResult, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { pathExists } from '@better-effect/tools-io';
import type { Command, Environment } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';

export const PLAIN_GIT: Command = Object.freeze(['git']);
export const FIND_LIMIT_MS = 20_000;

export interface GitProgramInput {
  readonly exec: Exec;
  readonly env: Environment;
  readonly shim?: string;
  readonly finder?: string;
}

function isThere(file: string): boolean {
  const found = pathExists(file);
  return found.kind === 'ok' && found.value;
}

function firstGitOf(env: Environment): string | undefined {
  return (env['PATH'] ?? '')
    .split(path.delimiter)
    .filter((folder) => path.isAbsolute(folder))
    .map((folder) => path.join(folder, 'git'))
    .find(isThere);
}

export function gitProgramOf(input: GitProgramInput): Op<Command> {
  const { shim = '/usr/bin/git', finder = '/usr/bin/xcrun' } = input;
  return op('git-program')(async (ctx) => {
    if (firstGitOf(input.env) !== shim || !isThere(finder)) return PLAIN_GIT;
    const found = await ctx.use(
      asResult(input.exec({ command: finder, args: ['--find', 'git'], timeout: FIND_LIMIT_MS })),
    );
    if (found.kind !== 'ok' || found.value.code !== 0) return PLAIN_GIT;
    const program = found.value.stdout.trim();
    const isReal = path.isAbsolute(program) && path.basename(program) === 'git';
    return isReal && program !== shim && isThere(program) ? [program] : PLAIN_GIT;
  });
}
