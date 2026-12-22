import type { WorktreeFacts } from '@better-effect/zf-worktrees';
import type { WorktreeRecord } from '@better-effect/zf-model';
import type { Claimed } from '@better-effect/zf-claims';
import type { PrepareContext } from './order-build.ts';

export interface MadeTree {
  readonly record: WorktreeRecord;
  readonly baseSha: string;
  readonly behindMain?: number;
}

interface MadeFacts {
  readonly record: WorktreeRecord;
  readonly baseSha: string;
  readonly behindMain: number | undefined;
  readonly catchUpRefused: string | undefined;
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
  return {
    record: made.record,
    baseSha: made.baseSha,
    ...(behind > 0 ? { behindMain: behind } : {}),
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
