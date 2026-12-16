import { run } from '@better-effect/core';
import { runCapturedOp } from './airlocks/hook-io.ts';
import type { Environment, PushedRef } from './push-checks.ts';

const RED_SUBJECT = Object.freeze(/^test(?:\([^)]*\))?!?: .+ red$/u);
const ISSUE_REF = Object.freeze(/^refs\/heads\/issue-(\d+)$/u);
const GITHUB_REMOTE = Object.freeze(/github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?$/u);
const TAB = '\t';
const TOKEN_VARIABLE = 'GITHUB_TOKEN';
const FALLBACK_TOKEN_VARIABLE = 'GH_TOKEN';
const SUCCESS = 0;
const GH_TOKEN_ARGS: readonly string[] = Object.freeze(['auth', 'token']);
const LOG_ARGS: readonly string[] = Object.freeze([
  'log',
  '--first-parent',
  '--no-merges',
  '-1',
  '--format=%H%x09%s',
]);

export function isRedSubject(subject: string): boolean {
  return RED_SUBJECT.test(subject);
}

export function issueOfRef(remoteRef: string): number | undefined {
  const match = ISSUE_REF.exec(remoteRef);
  return match === null ? undefined : Number(match[1]);
}

export function repositoryOf(url: string): string | undefined {
  const match = GITHUB_REMOTE.exec(url.trim());
  return match === null ? undefined : `${String(match[1])}/${String(match[2])}`;
}

export async function ghAuthToken(cwd: string): Promise<string | undefined> {
  const ended = await run(runCapturedOp('gh', GH_TOKEN_ARGS, { cwd }));
  if (ended.kind !== 'ok' || ended.value.status !== SUCCESS) return undefined;
  const token = ended.value.output.trim();
  return token === '' ? undefined : token;
}

export async function redCommitOfPush(
  root: string,
  env: Environment,
  ref: PushedRef,
): Promise<string | undefined> {
  if (issueOfRef(ref.remoteRef) === undefined) return undefined;
  const ended = await run(runCapturedOp('git', [...LOG_ARGS, ref.localSha], { cwd: root, env }));
  if (ended.kind !== 'ok' || ended.value.status !== SUCCESS) return undefined;
  const line = ended.value.output.trim();
  const tab = line.indexOf(TAB);
  if (tab < 0) return undefined;
  const sha = line.slice(0, tab);
  return isRedSubject(line.slice(tab + 1)) ? sha : undefined;
}

export async function redScopeEnvironment(
  root: string,
  env: Environment,
  issue: number,
  ghToken: (() => Promise<string | undefined>) | undefined,
): Promise<Environment> {
  const hookToken = env[TOKEN_VARIABLE];
  const fallbackToken = env[FALLBACK_TOKEN_VARIABLE];
  const token = hookToken ?? fallbackToken ?? (ghToken === undefined ? undefined : await ghToken());
  const remote = await run(
    runCapturedOp('git', ['remote', 'get-url', 'origin'], { cwd: root, env }),
  );
  const repository =
    remote.kind === 'ok' && remote.value.status === SUCCESS
      ? repositoryOf(remote.value.output)
      : undefined;
  return {
    ...env,
    PR_BODY: `Closes #${String(issue)}`,
    GITHUB_HEAD_REF: `issue-${String(issue)}`,
    GITHUB_REPOSITORY: repository,
    [TOKEN_VARIABLE]: token,
  };
}
