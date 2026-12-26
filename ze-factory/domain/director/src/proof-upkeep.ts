import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { dropClosedProofs } from '@better-effect/zf-gates';
import type { BoardSource, GitPort, IssueTrackerPort } from '@better-effect/zf-ports';

export interface ProofUpkeepPorts {
  readonly git: Pick<GitPort, 'deleteRemoteRef' | 'remoteRefs'>;
  readonly source: BoardSource;
  readonly tracker: Pick<IssueTrackerPort, 'issue'>;
  readonly now: () => number;
}

export function dropProofsOf(ports: ProofUpkeepPorts): () => Op<readonly string[]> {
  return () =>
    op('proof-upkeep')(async (ctx) => {
      const read = await ctx.use(settle(ports.source.board(ports.now())));
      const open = new Set(
        read.kind === 'ok' ? read.value.board.issues.map((issue) => issue.number) : [],
      );
      const isClosed = (issue: number): Op<boolean> =>
        op('proof-issue-closed')(async (each) => {
          if (open.has(issue)) return false;
          const found = await each.use(settle(ports.tracker.issue(issue)));
          return found.kind === 'ok' && found.value.state === 'closed';
        });
      return ctx.use(dropClosedProofs(ports.git, isClosed));
    });
}
