import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { orElse } from '@better-effect/core';
import { airlock, NamedError, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorMessage, isString, propertyOf } from '@better-effect/kernel/guards';

export class PickError extends NamedError('PickError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export class GhRateLimitError extends NamedError('GhRateLimitError')<{
  readonly message: string;
  readonly cause?: unknown;
  readonly transient: true;
}> {}

export type GhFailure = PickError | GhRateLimitError;

export interface GhOptions {
  readonly token?: string;
  readonly command?: string;
}

export const GH_OUTPUT_LIMIT = 268_435_456;
export const COLOR_VARIABLES: readonly string[] = Object.freeze([
  'FORCE_COLOR',
  'GH_FORCE_TTY',
  'CLICOLOR_FORCE',
]);

const RATE_LIMIT_TEXT: Readonly<RegExp> = Object.freeze(/rate limit/iu);
const SECONDARY_RATE_LIMIT_TEXT: Readonly<RegExp> = Object.freeze(/secondary rate limit/iu);
const RATE_LIMIT_STATUS: Readonly<RegExp> = Object.freeze(/\bHTTP (?:403|429)\b/u);
const execFileAsync = Object.freeze(promisify(execFile));

function plainEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !COLOR_VARIABLES.includes(name)),
  );
}

function isRateLimit(thrown: unknown): boolean {
  const text = propertyOf(thrown, 'stderr', isString) ?? errorMessage(thrown);
  return (
    SECONDARY_RATE_LIMIT_TEXT.test(text) ||
    (RATE_LIMIT_TEXT.test(text) && RATE_LIMIT_STATUS.test(text))
  );
}

function classify(args: readonly string[], thrown: unknown): GhFailure {
  const message = `gh ${args.join(' ')}: ${errorMessage(thrown)}`;
  return isRateLimit(thrown)
    ? new GhRateLimitError({ message, cause: thrown, transient: true })
    : new PickError({ message, cause: thrown });
}

export function ghCall(args: readonly string[], options: GhOptions = {}): Op<string, GhFailure> {
  const { token = '', command = 'gh' } = options;
  return airlock<GhFailure>({
    classify: (thrown) => classify(args, thrown),
    retryOnError: false,
  })(async (signal) => {
    const answer = await execFileAsync(command, [...args], {
      encoding: 'utf8',
      signal,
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
