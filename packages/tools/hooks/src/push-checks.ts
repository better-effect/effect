import { ok, run } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import type { Captured } from './airlocks/hook-io.ts';
import { runCapturedOp, runInheritedOp, runTeedOp } from './airlocks/hook-io.ts';
import { EXIT_CLEAN, EXIT_SETUP } from '@better-effect/tools-changed-files/exit-codes';
import type { HookSettings } from './settings.ts';
import type { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import { ghAuthToken, issueOfRef, redCommitOfPush, redScopeEnvironment } from './push-red-scope.ts';

export const REPORT_PREFIX = 'push-checks:';
export const PACKAGE_RUNNER = 'pnpm';
export const NODE_RUNNER = 'node';
export const RED_SCOPE_FLAGS: readonly string[] = Object.freeze([
  '--conditions=@better-effect/source',
]);
export const BRANCH_REF_PREFIX = 'refs/heads/';
export const PUSHED_REF_FIELDS = 4;
export const NOTHING_TO_CHECK = 'nothing to check (deletion or tag push)';
export type PushSettings = Pick<
  HookSettings,
  'base' | 'buildProject' | 'pushTargets' | 'redScopeConfig' | 'redScopeScript'
>;

export const CHANGED_LINT_ARGS: readonly string[] = Object.freeze([
  'nx',
  'run',
  'tools:changed-lint',
  '--output-style=static',
]);

export function buildArgs(settings: PushSettings): readonly string[] {
  return ['nx', 'run-many', '-t', 'build', '-p', settings.buildProject, '--output-style=static'];
}

export function affectedArgs(settings: PushSettings): readonly string[] {
  return [
    'nx',
    'affected',
    '-t',
    settings.pushTargets,
    `--base=${settings.base}`,
    '--output-style=static',
  ];
}

function baseParts(base: string): { readonly remote: string; readonly branch: string } {
  const [remote = '', ...branch] = base.split('/');
  return { remote, branch: branch.join('/') };
}

export function fetchHint(base: string): string {
  const { remote, branch } = baseParts(base);
  return `run: git fetch ${remote} ${branch}`;
}

function verifyBaseArgs(base: string): readonly string[] {
  return ['rev-parse', '--verify', '--quiet', `refs/remotes/${base}^{commit}`];
}

function fetchBaseArgs(base: string): readonly string[] {
  const { remote, branch } = baseParts(base);
  return ['fetch', '--quiet', remote, branch];
}

const DELETED_SHA = Object.freeze(/^0+$/);
const WHITESPACE = Object.freeze(/\s+/);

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
    env?: Environment,
  ) => Promise<Result<number, ScriptIoError>>;
  readonly runNx?: (
    command: string,
    args: readonly string[],
    cwd: string,
    env?: Environment,
  ) => Promise<Result<number, ScriptIoError>>;
  readonly ghToken?: () => Promise<string | undefined>;
}

export type TeedRun = (
  command: string,
  args: readonly string[],
  cwd: string,
  env?: Environment,
) => Promise<Result<Captured, ScriptIoError>>;

const NX_SQLITE_FAILURE = 'FOREIGN KEY constraint failed';

function report(message: string): void {
  console.error(`${REPORT_PREFIX} ${message}`);
}

export function withSqliteRetry(
  runTeed: TeedRun,
): (
  command: string,
  args: readonly string[],
  cwd: string,
  env?: Environment,
) => Promise<Result<number, ScriptIoError>> {
  return async (command, args, cwd, env) => {
    const first = await runTeed(command, args, cwd, env);
    if (first.kind !== 'ok') return first;
    if (first.value.status === EXIT_CLEAN || !first.value.output.includes(NX_SQLITE_FAILURE)) {
      return ok(first.value.status);
    }
    report(`${command} hit the Nx SQLite foreign key error and runs once more`);
    const second = await runTeed(command, args, cwd, env);
    return second.kind === 'ok' ? ok(second.value.status) : second;
  };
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
  const ended = await run(runCapturedOp('git', args, { cwd: root, env }));
  return ended.kind === 'ok' ? ok(ended.value.status) : ended;
}

async function hasBase(root: string, env: Environment, base: string): Promise<boolean> {
  const ended = await gitStatus(root, env, verifyBaseArgs(base));
  return ended.kind === 'ok' && ended.value === EXIT_CLEAN;
}

export async function resolveBase(
  root: string,
  env: Environment,
  base: string,
): Promise<BaseResult> {
  const found: BaseResult = { ok: true, base };
  if (await hasBase(root, env, base)) return found;
  const fetched = await gitStatus(root, env, fetchBaseArgs(base));
  if (fetched.kind === 'ok' && fetched.value === EXIT_CLEAN && (await hasBase(root, env, base))) {
    return found;
  }
  return { ok: false, reason: `${base} is missing and the fetch failed. ${fetchHint(base)}` };
}

export function defaultTools(): Tools {
  const teedRun: TeedRun = async (command, args, cwd, env) =>
    run(runTeedOp(command, args, env === undefined ? { cwd } : { cwd, env }));
  return {
    run: async (command, args, cwd, env) =>
      run(runInheritedOp(command, args, env === undefined ? { cwd } : { cwd, env })),
    runNx: withSqliteRetry(teedRun),
    ghToken: async () => ghAuthToken(process.cwd()),
  };
}

export function redScopeArgs(settings: PushSettings): readonly string[] {
  return [...RED_SCOPE_FLAGS, settings.redScopeScript, '--config', settings.redScopeConfig];
}

async function redScopeStep(
  tools: Tools,
  checkout: { readonly root: string; readonly env: Environment; readonly args: readonly string[] },
  refs: readonly PushedRef[],
): Promise<number> {
  const { root, env, args } = checkout;
  for (const ref of refs) {
    const issue = issueOfRef(ref.remoteRef);
    if (issue === undefined || skipsChecks(ref)) continue;
    const red = await redCommitOfPush(root, env, ref);
    if (red === undefined) continue;
    const scoped = await redScopeEnvironment(root, env, issue, tools.ghToken);
    const ended = await tools.run(NODE_RUNNER, [...args, red], root, scoped);
    if (ended.kind !== 'ok') {
      const detail = ended.kind === 'failure' ? ended.error.message : ended.kind;
      report(`${NODE_RUNNER} cannot start: ${detail}`);
      return EXIT_SETUP;
    }
    if (ended.value !== EXIT_CLEAN) return ended.value;
  }
  return EXIT_CLEAN;
}

async function step(tools: Tools, root: string, args: readonly string[]): Promise<number> {
  const runner = tools.runNx ?? tools.run;
  const ended = await runner(PACKAGE_RUNNER, args, root);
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
  settings: PushSettings,
): Promise<number> {
  const refs = parsePushedRefs(stdin);
  if (isNothingToCheck(refs)) {
    console.log(`${REPORT_PREFIX} ${NOTHING_TO_CHECK}`);
    return EXIT_CLEAN;
  }
  const resolved = await resolveBase(root, env, settings.base);
  if (!resolved.ok) {
    report(resolved.reason);
    return EXIT_SETUP;
  }
  const scoped = await redScopeStep(tools, { root, env, args: redScopeArgs(settings) }, refs);
  if (scoped !== EXIT_CLEAN) return scoped;
  const built = await step(tools, root, buildArgs(settings));
  if (built !== EXIT_CLEAN) return built;
  const affected = await step(tools, root, affectedArgs(settings));
  if (affected !== EXIT_CLEAN) return affected;
  return step(tools, root, CHANGED_LINT_ARGS);
}
