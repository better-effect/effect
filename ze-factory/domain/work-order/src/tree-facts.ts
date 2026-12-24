import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  factsReadOf,
  ownerOf,
  readWorktreeFacts,
  worktreesRootOf,
} from '@better-effect/zf-worktrees';
import type { FactsRead, PullHead, WorktreeFacts } from '@better-effect/zf-worktrees';
import type { ItemSnapshot, StateError, WorkOrder, WorktreeRecord } from '@better-effect/zf-model';
import type { Claimed } from '@better-effect/zf-claims';
import type { PrepareContext } from './order-build.ts';

export interface MadeTree {
  readonly record: WorktreeRecord;
  readonly baseSha: string;
  readonly behindMain?: number;
  readonly mergedMain?: string;
}

interface MadeFacts {
  readonly record: WorktreeRecord;
  readonly baseSha: string;
  readonly behindMain: number | undefined;
  readonly catchUpRefused: string | undefined;
  readonly mergedMain?: { readonly sha: string; readonly commits: number };
}

export function madeTreeOf(
  context: Pick<PrepareContext, 'log'>,
  claimed: Pick<Claimed, 'slot' | 'runId'>,
  made: MadeFacts,
): MadeTree {
  const behind = made.behindMain ?? 0;
  if (made.catchUpRefused !== undefined) {
    context.log?.event({
      slot: claimed.slot,
      runId: claimed.runId,
      event: 'catch-up-refused',
      detail: {
        path: made.record.path,
        base: made.catchUpRefused,
        behind: made.behindMain ?? null,
      },
    });
  }
  if (made.mergedMain !== undefined) {
    context.log?.event({
      slot: claimed.slot,
      runId: claimed.runId,
      event: 'main-merged',
      detail: { path: made.record.path, ...made.mergedMain },
    });
  }
  return {
    record: made.record,
    baseSha: made.baseSha,
    ...(behind > 0 ? { behindMain: behind } : {}),
    ...(made.mergedMain === undefined ? {} : { mergedMain: made.mergedMain.sha }),
  };
}

export function orderTreeOf(tree: MadeTree | undefined): WorkOrder['worktree'] {
  if (tree === undefined) return null;
  const { record, baseSha, behindMain = 0, mergedMain } = tree;
  return {
    path: record.path,
    branch: record.branch,
    detached: record.detached,
    baseSha,
    ...(behindMain > 0 ? { behindMain } : {}),
    ...(mergedMain === undefined ? {} : { mergedMain }),
  };
}

export function logLeftovers(
  context: Pick<PrepareContext, 'log'>,
  claimed: Pick<Claimed, 'slot' | 'runId'>,
  facts: Pick<WorktreeFacts, 'pruned' | 'kept'>,
): void {
  const rows = [
    ...(facts.pruned ?? []).map((row) => ({ event: 'leftover-worktree-removed', row })),
    ...(facts.kept ?? []).map((row) => ({ event: 'leftover-kept', row })),
  ];
  for (const { event, row } of rows) {
    context.log?.event({
      slot: claimed.slot,
      runId: claimed.runId,
      event,
      detail: { path: row.path, name: row.name, why: row.why },
    });
  }
}

function pullHeadOf(snapshot: ItemSnapshot): PullHead | undefined {
  const { pull } = snapshot;
  return pull === undefined ? undefined : { number: pull.number, headSha: pull.headSha };
}

export function factsOf(
  context: PrepareContext,
  claimed: Claimed,
  input: { readonly snapshot: ItemSnapshot; readonly branch: string },
): Op<FactsRead, StateError> {
  return op<{ errors: StateError }>('prepare-facts')(async (ctx) => {
    const facts = await ctx.use(
      factsReadOf(
        readWorktreeFacts(context.git, context.files, {
          mainClone: context.mainClone,
          root: worktreesRootOf(context.mainClone, context.worktreesFolder),
          state: claimed.state,
          issue: claimed.issue,
          branch: input.branch,
          pull: pullHeadOf(input.snapshot),
          continues: claimed.continues,
          leftovers: {
            owner: ownerOf(claimed.runId),
            instance: context.instance,
            standing: context.standing,
            lock: context.lock,
          },
        }),
      ),
    );
    if (facts.ok) logLeftovers(context, claimed, facts.value);
    return facts;
  });
}
