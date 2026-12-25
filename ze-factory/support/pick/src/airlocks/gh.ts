import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { orElse } from '@better-effect/core';
import { airlock, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { classify, plainEnvironment, PickError } from '../gh-support.ts';
import type { GhParts } from '../gh-access.ts';
import type { GhFailure } from '../gh-support.ts';

export interface GhOptions extends GhParts {
  readonly command?: string;
  readonly timeoutMs?: number;
  readonly pageRows?: number;
}

export const GH_OUTPUT_LIMIT = 268_435_456;
export const GH_LIMIT_MS = 60_000;
const execFileAsync = Object.freeze(promisify(execFile));

export function ghCall(args: readonly string[], options: GhOptions = {}): Op<string, GhFailure> {
  const { token = '', command = 'gh', timeoutMs = GH_LIMIT_MS, send, pageRows } = options;
  if (send !== undefined) {
    return send(args, { timeoutMs, ...(pageRows === undefined ? {} : { pageRows }) });
  }
  return airlock<GhFailure>({
    classify: (thrown) => classify(args, thrown, timeoutMs),
    retryOnError: false,
  })(async (signal) => {
    const answer = await execFileAsync(command, [...args], {
      encoding: 'utf8',
      signal,
      timeout: timeoutMs,
      killSignal: 'SIGKILL',
      maxBuffer: GH_OUTPUT_LIMIT,
      env: { ...plainEnvironment(), NO_COLOR: '1', ...(token === '' ? {} : { GH_TOKEN: token }) },
    });
    return answer.stdout;
  });
}

export const NO_TOKEN =
  'no GitHub token. Fix: export GH_TOKEN=$(gh auth token), then run pick again.';

export const TOKEN_VARIABLES: readonly string[] = Object.freeze(['GH_TOKEN', 'GITHUB_TOKEN']);

const unread = Object.freeze(op('unread-token')(async () => Promise.resolve('')));

export function readAuthToken(): Op<string, GhFailure> {
  return ghCall(['auth', 'token']);
}

export function tokenOf(
  env: Readonly<Record<string, string | undefined>>,
  readAuth: () => Op<string, GhFailure>,
): Op<string, PickError> {
  return op<{ errors: PickError }>('token-of')(async (ctx) => {
    for (const name of TOKEN_VARIABLES) {
      const value = env[name]?.trim() ?? '';
      if (value !== '') return value;
    }
    const token = (await ctx.use(orElse(readAuth(), () => unread))).trim();
    return token === '' ? ctx.fail(new PickError({ message: NO_TOKEN })) : token;
  });
}
