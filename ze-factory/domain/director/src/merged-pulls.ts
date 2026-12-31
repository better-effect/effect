import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { DEFAULT_CLEANUP } from '@better-effect/zf-model';
import type { DirectorConfig } from '@better-effect/zf-model';
import type { TrackerPort } from '@better-effect/zf-ports';
import type { BranchPull, MergedRule } from '@better-effect/zf-worktrees';

type PullReads = Pick<TrackerPort, 'openPullOf' | 'endedPullOf'>;

const UNREAD: BranchPull = Object.freeze({ kind: 'unread' });
const NOT_MERGED: BranchPull = Object.freeze({ kind: 'not-merged' });
const NONE: BranchPull = Object.freeze({ kind: 'none' });

function readPull(tracker: PullReads, branch: string): Op<BranchPull> {
  return op('merged-pull-read')(async (task) => {
    const ended = await task.use(settle(tracker.endedPullOf(branch)));
    if (ended.kind !== 'ok') return UNREAD;
    if (ended.value !== undefined) {
      const { number, state, mergedAt } = ended.value;
      if (state !== 'merged') return NOT_MERGED;
      return mergedAt === undefined ? UNREAD : { kind: 'merged', number, mergedAt };
    }
    const open = await task.use(settle(tracker.openPullOf(branch)));
    if (open.kind !== 'ok') return UNREAD;
    return open.value === undefined ? NONE : NOT_MERGED;
  });
}

export function mergedRuleOf(tracker: PullReads): MergedRule {
  const known = new Map<string, BranchPull>();
  return {
    pullOf: (branch) =>
      op('merged-pull')(async (task) => {
        const seen = known.get(branch);
        if (seen !== undefined) return seen;
        const read = await task.use(readPull(tracker, branch));
        known.set(branch, read);
        return read;
      }),
  };
}

export function mergedPartOf(
  config: Pick<DirectorConfig, 'cleanup'>,
  tracker: () => PullReads,
): { readonly merged?: MergedRule } {
  const { removeMerged } = config.cleanup ?? DEFAULT_CLEANUP;
  return removeMerged ? { merged: mergedRuleOf(tracker()) } : {};
}
