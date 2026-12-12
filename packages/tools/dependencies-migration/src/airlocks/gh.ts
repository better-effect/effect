import { execFileSync } from 'node:child_process';
import { airlockSync, NamedError } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';

export class MigrationError extends NamedError('MigrationError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export const GH_OUTPUT_LIMIT = 268_435_456;
export const COLOR_VARIABLES: readonly string[] = Object.freeze([
  'FORCE_COLOR',
  'GH_FORCE_TTY',
  'CLICOLOR_FORCE',
]);

function plainEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !COLOR_VARIABLES.includes(name)),
  );
}

export function gh(args: readonly string[]): SyncResult<string, MigrationError> {
  return airlockSync(
    () =>
      execFileSync('gh', [...args], {
        encoding: 'utf8',
        stdio: 'pipe',
        maxBuffer: GH_OUTPUT_LIMIT,
        env: { ...plainEnvironment(), NO_COLOR: '1' },
      }),
    (thrown) =>
      new MigrationError({
        message: `gh ${args.join(' ')}: ${errorMessage(thrown)}`,
        cause: thrown,
      }),
  );
}

export function pause(seconds: number): SyncResult<string, MigrationError> {
  return airlockSync(
    () => execFileSync('sleep', [String(seconds)], { encoding: 'utf8', stdio: 'pipe' }),
    (thrown) => new MigrationError({ message: `sleep: ${errorMessage(thrown)}`, cause: thrown }),
  );
}
