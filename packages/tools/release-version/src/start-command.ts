import { NamedError, op, runMain } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { argv, cwd } from 'node:process';
import { realPath } from '@better-effect/tools-io';
import { EXIT_PASS } from './constants.ts';

class ReleaseVersionExit extends NamedError('ReleaseVersionExit')<{ readonly code: number }> {}

export type Command = (root: string, args: readonly string[]) => Op<number>;

function isThisFile(entry: string | undefined, file: string): boolean {
  if (entry === undefined) return false;
  const real = realPath(entry);
  return real.kind === 'ok' && real.value === file;
}

export function startCommand(file: string, command: Command): void {
  if (isThisFile(argv[1], file)) {
    runMain(
      op<{ errors: ReleaseVersionExit }>('release-version-entry')(async (ctx) => {
        const code = await ctx.use(command(cwd(), argv.slice(2)));
        return code === EXIT_PASS ? code : ctx.fail(new ReleaseVersionExit({ code }));
      }),
      { exitCode: (failure) => failure.code, report: false, signals: [] },
    );
  }
}
