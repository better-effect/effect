import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, issueOfWipRef, WIP_BRANCHES } from '@better-effect/zf-model';
import type { GitError } from '@better-effect/zf-model';
import type { GitPort, IssueTrackerPort, Log } from '@better-effect/zf-ports';

export const WIP_SWEEP_LIMIT = 50;

export interface WipSweepPorts {
  readonly git: Pick<GitPort, 'remoteRefs' | 'deleteRemoteRef'>;
  readonly tracker: Pick<IssueTrackerPort, 'issue'>;
  readonly log: Log;
  readonly live: () => readonly number[];
}
export interface WipSweepMemory {
  after: number;
}

function inTurn(issues: readonly number[], after: number): readonly number[] {
  const sorted = [...issues].toSorted((one, two) => one - two);
  const later = sorted.filter((issue) => issue > after);
  return [...later, ...sorted.filter((issue) => issue <= after)].slice(0, WIP_SWEEP_LIMIT);
}

function sweptOne(ports: WipSweepPorts, issue: number): Op<void> {
  return op('wip-swept-one')(async (ctx) => {
    const read = await ctx.use(attempt(ports.tracker.issue(issue)));
    if (read.kind === 'failed' || read.value.state !== 'closed') return;
    if (ports.live().includes(issue)) return;
    const ref = `refs/heads/wip/${String(issue)}`;
    const dropped = await ctx.use(attempt(ports.git.deleteRemoteRef({ ref, sha: undefined })));
    ports.log.event(
      dropped.kind === 'ok'
        ? { event: 'wip-branch-deleted', detail: { issue, how: dropped.value } }
        : { event: 'wip-branch-kept', detail: { issue, why: dropped.error.message } },
    );
  });
}

export function wipSweepOf(ports: WipSweepPorts, memory: WipSweepMemory): () => Op<void, GitError> {
  return () =>
    op<{ errors: GitError }>('wip-sweep')(async (ctx) => {
      const refs = await ctx.use(ports.git.remoteRefs(WIP_BRANCHES));
      const issues = refs.flatMap((ref) => issueOfWipRef(ref) ?? []);
      for (const issue of inTurn(issues, memory.after)) {
        await ctx.use(sweptOne(ports, issue));
        memory.after = issue;
      }
    });
}
