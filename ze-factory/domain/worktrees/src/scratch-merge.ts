import { createHash } from 'node:crypto';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord, isString } from '@better-effect/kernel/guards';
import { attemptGit } from '@better-effect/zf-model';
import type { SerialLock } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { untrustedReason } from './scratch-keep.ts';

export interface ScratchMerge {
  readonly head: string;
  readonly mergeHead: string;
  readonly fingerprint: string;
}

export type MergeEnd =
  | { readonly kind: 'none' }
  | { readonly kind: 'aborted'; readonly mergeHead: string }
  | { readonly kind: 'kept'; readonly reason: string };

export interface MergeEndInput {
  readonly path: string;
  readonly merge: ScratchMerge;
  readonly lock: SerialLock | undefined;
}

const MERGE_MARK = 'MERGE_HEAD';

export function scratchMergeOf(value: unknown): ScratchMerge | undefined {
  if (!isRecord(value)) return undefined;
  const { head, mergeHead, fingerprint } = value;
  return isString(head) && isString(mergeHead) && isString(fingerprint)
    ? { head, mergeHead, fingerprint }
    : undefined;
}

function fingerprintOf(git: GitPort, path: string): Op<string | undefined> {
  return op('scratch-merge-fingerprint')(async (ctx) => {
    const index = await ctx.use(attemptGit(git.stageCopy(path)));
    if (!index.ok) return undefined;
    const raw = await ctx.use(attemptGit(git.diffCachedRaw(path, index.value)));
    await ctx.use(attemptGit(git.dropStage(index.value)));
    return raw.ok ? createHash('sha256').update(raw.value).digest('hex') : undefined;
  });
}

export function recordMerge(git: GitPort, path: string): Op<ScratchMerge | undefined> {
  return op('scratch-merge-record')(async (ctx) => {
    const operation = await ctx.use(attemptGit(git.operationIn(path)));
    if (!operation.ok || operation.value !== MERGE_MARK) return undefined;
    const head = await ctx.use(attemptGit(git.head(path)));
    const mark = await ctx.use(attemptGit(git.readGitFile(path, MERGE_MARK)));
    const mergeHead = mark.ok ? mark.value?.trim() : undefined;
    if (!head.ok || mergeHead === undefined || mergeHead === '') return undefined;
    const fingerprint = await ctx.use(fingerprintOf(git, path));
    return fingerprint === undefined ? undefined : { head: head.value, mergeHead, fingerprint };
  });
}

function kept(reason: string): MergeEnd {
  return { kind: 'kept', reason };
}

function unchangedReason(git: GitPort, input: MergeEndInput): Op<string | undefined> {
  const { path, merge } = input;
  return op('scratch-merge-unchanged-reason')(async (ctx) => {
    const head = await ctx.use(attemptGit(git.head(path)));
    if (!head.ok || head.value !== merge.head) {
      return `the head of ${path} is not the head that the runner merged`;
    }
    const mark = await ctx.use(attemptGit(git.readGitFile(path, MERGE_MARK)));
    if (!mark.ok || mark.value?.trim() !== merge.mergeHead) {
      return `the merge in ${path} is not the merge that the runner started`;
    }
    const now = await ctx.use(fingerprintOf(git, path));
    return now === merge.fingerprint
      ? undefined
      : `a file of ${path} is not as the merge of the runner left it`;
  });
}

export function endRunnerMerge(git: GitPort, input: MergeEndInput): Op<MergeEnd> {
  const { path, merge } = input;
  return op('scratch-merge-end')(async (ctx) => {
    const operation = await ctx.use(attemptGit(git.operationIn(path)));
    if (!operation.ok) return kept(`its operation state cannot be read: ${operation.detail}`);
    if (operation.value === undefined) return { kind: 'none' };
    if (operation.value !== MERGE_MARK) return kept('another operation is in progress in it');
    const untrusted = await ctx.use(untrustedReason(git, path));
    if (untrusted !== undefined) return kept(untrusted);
    const changed = await ctx.use(unchangedReason(git, input));
    if (changed !== undefined) return kept(changed);
    const work = attemptGit(git.abortMerge(path));
    const aborted = await ctx.use(input.lock === undefined ? work : input.lock.run(work));
    return aborted.ok
      ? { kind: 'aborted', mergeHead: merge.mergeHead }
      : kept(`the merge in ${path} was not aborted: ${aborted.detail}`);
  });
}
