import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { runCaptured, runInherited } from './airlocks/hook-io.ts';
import { DEFAULT_BASE, EXIT_SETUP } from './changed-lint-files.ts';
import type { ScriptIoError } from './script-io-error.ts';

export const REPORT_PREFIX = 'push-checks:';
export const EXIT_CLEAN = 0;
export const PACKAGE_RUNNER = 'pnpm';
export const PUSH_TARGETS = 'lint,typecheck,test';
export const FETCH_HINT = 'run: git fetch origin main';
export const BRANCH_REF_PREFIX = 'refs/heads/';
export const BASE_REF = `refs/remotes/${DEFAULT_BASE}`;
export const BASE_REMOTE = 'origin';
export const BASE_BRANCH = 'main';
export const PUSHED_REF_FIELDS = 4;
export const NOTHING_TO_CHECK = 'nothing to check (deletion or tag push)';
export const BUILD_ARGS: readonly string[] = Object.freeze([
  'nx',
  'run-many',
  '-t',
  'build',
  '-p',
  'lint',
  '--output-style=static',
]);
export const AFFECTED_ARGS: readonly string[] = Object.freeze([
  'nx',
  'affected',
  '-t',
  PUSH_TARGETS,
  `--base=${DEFAULT_BASE}`,
  '--output-style=static',
]);
export const VERIFY_BASE_ARGS: readonly string[] = Object.freeze([
  'rev-parse',
  '--verify',
  '--quiet',
  `${BASE_REF}^{commit}`,
]);
export const FETCH_BASE_ARGS: readonly string[] = Object.freeze([
  'fetch',
  '--quiet',
  BASE_REMOTE,
  BASE_BRANCH,
]);

const DELETED_SHA = /^0+$/;
const WHITESPACE = /\s+/;

export type Environment = Readonly<Record<string, string | undefined>>;

export interface PushedRef {
  readonly localRef: string;
  readonly localSha: string;
  readonly remoteRef: string;
  readonly remoteSha: string;
}

export type BaseResult =
  | { readonly ok: true; readonly base: string }
  | { readonly ok: false; readonly reason: string };

export interface Tools {
  readonly run: (
    command: string,
    args: readonly string[],
    cwd: string,
  ) => Promise<Result<number, ScriptIoError>>;
}

export function parsePushedRefs(text: string): readonly PushedRef[] {
  const refs: PushedRef[] = [];
  for (const line of text.split('\n')) {
    const [localRef, localSha, remoteRef, remoteSha, ...rest] = line.trim().split(WHITESPACE);
    if (
      localRef !== undefined &&
      localSha !== undefined &&
      remoteRef !== undefined &&
      remoteSha !== undefined &&
      rest.length === 0
    ) {
      refs.push({ localRef, localSha, remoteRef, remoteSha });
    }
  }
  return refs;
}

function skipsChecks(ref: PushedRef): boolean {
  return DELETED_SHA.test(ref.localSha) || !ref.remoteRef.startsWith(BRANCH_REF_PREFIX);
}

export function isNothingToCheck(refs: readonly PushedRef[]): boolean {
  return refs.length > 0 && refs.every(skipsChecks);
}

async function gitStatus(
  root: string,
  env: Environment,
  args: readonly string[],
): Promise<Result<number, ScriptIoError>> {
  const ended = await runCaptured('git', args, { cwd: root, env });
  return ended.kind === 'ok' ? ok(ended.value.status) : ended;
}

async function hasBase(root: string, env: Environment): Promise<boolean> {
  const ended = await gitStatus(root, env, VERIFY_BASE_ARGS);
  return ended.kind === 'ok' && ended.value === EXIT_CLEAN;
}

export async function resolveBase(root: string, env: Environment): Promise<BaseResult> {
  const found: BaseResult = { ok: true, base: DEFAULT_BASE };
  if (await hasBase(root, env)) return found;
  const fetched = await gitStatus(root, env, FETCH_BASE_ARGS);
  if (fetched.kind === 'ok' && fetched.value === EXIT_CLEAN && (await hasBase(root, env))) {
    return found;
  }
  return { ok: false, reason: `${DEFAULT_BASE} is missing and the fetch failed. ${FETCH_HINT}` };
}

export function defaultTools(): Tools {
  return {
    run: async (command, args, cwd) => runInherited(command, args, { cwd }),
  };
}

function report(message: string): void {
  console.error(`${REPORT_PREFIX} ${message}`);
}

async function step(tools: Tools, root: string, args: readonly string[]): Promise<number> {
  const ended = await tools.run(PACKAGE_RUNNER, args, root);
  if (ended.kind === 'ok') return ended.value;
  const detail = ended.kind === 'failure' ? ended.error.message : ended.kind;
  report(`${PACKAGE_RUNNER} cannot start (run: pnpm install): ${detail}`);
  return EXIT_SETUP;
}

export async function main(
  _args: readonly string[],
  root: string,
  tools: Tools,
  env: Environment,
  stdin: string,
): Promise<number> {
  if (isNothingToCheck(parsePushedRefs(stdin))) {
    console.log(`${REPORT_PREFIX} ${NOTHING_TO_CHECK}`);
    return EXIT_CLEAN;
  }
  const resolved = await resolveBase(root, env);
  if (!resolved.ok) {
    report(resolved.reason);
    return EXIT_SETUP;
  }
  const built = await step(tools, root, BUILD_ARGS);
  if (built !== EXIT_CLEAN) return built;
  return step(tools, root, AFFECTED_ARGS);
}
