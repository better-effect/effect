import { execFileSync } from 'node:child_process';
import { airlockSync, NamedError, notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';

export class PickError extends NamedError('PickError')<{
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

export function gh(args: readonly string[]): SyncResult<string, PickError> {
  return airlockSync(
    () =>
      execFileSync('gh', [...args], {
        encoding: 'utf8',
        stdio: 'pipe',
        maxBuffer: GH_OUTPUT_LIMIT,
        env: { ...plainEnvironment(), NO_COLOR: '1' },
      }),
    (thrown) =>
      new PickError({ message: `gh ${args.join(' ')}: ${errorMessage(thrown)}`, cause: thrown }),
  );
}

export const NO_TOKEN =
  'no GitHub token. Fix: export GH_TOKEN=$(gh auth token), then run pick again.';

export const tokenOf: (
  env: Readonly<Record<string, string | undefined>>,
  readAuth: () => SyncResult<string, PickError>,
) => SyncResult<string, PickError> = notImplemented;

export const readAuthToken: () => SyncResult<string, PickError> = notImplemented;
