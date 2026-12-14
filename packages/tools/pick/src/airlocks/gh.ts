import { execFileSync } from 'node:child_process';
import { airlockSync, err, NamedError, ok } from '@better-effect/kernel';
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

export function gh(args: readonly string[], token = ''): SyncResult<string, PickError> {
  return airlockSync(
    () =>
      execFileSync('gh', [...args], {
        encoding: 'utf8',
        stdio: 'pipe',
        maxBuffer: GH_OUTPUT_LIMIT,
        env: { ...plainEnvironment(), NO_COLOR: '1', ...(token === '' ? {} : { GH_TOKEN: token }) },
      }),
    (thrown) =>
      new PickError({ message: `gh ${args.join(' ')}: ${errorMessage(thrown)}`, cause: thrown }),
  );
}

export const NO_TOKEN =
  'no GitHub token. Fix: export GH_TOKEN=$(gh auth token), then run pick again.';

export const TOKEN_VARIABLES: readonly string[] = Object.freeze(['GH_TOKEN', 'GITHUB_TOKEN']);

export function tokenOf(
  env: Readonly<Record<string, string | undefined>>,
  readAuth: () => SyncResult<string, PickError>,
): SyncResult<string, PickError> {
  for (const name of TOKEN_VARIABLES) {
    const value = env[name]?.trim() ?? '';
    if (value !== '') return ok(value);
  }
  const read = readAuth();
  const token = read.kind === 'ok' ? read.value.trim() : '';
  return token === '' ? err(new PickError({ message: NO_TOKEN })) : ok(token);
}

export function readAuthToken(): SyncResult<string, PickError> {
  return gh(['auth', 'token']);
}
