import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  MERGE_FILE,
  MERGE_WHAT,
  factsReadOf,
  mergeNoteText,
  ownerOf,
  readWorktreeFacts,
} from '@better-effect/zf-worktrees';
import type { BaseMerge, FactsRead, PullHead, WorktreeFacts } from '@better-effect/zf-worktrees';
import { INPUTS_FOLDER } from './inputs.ts';
import type { InputFile } from './inputs.ts';
import type { ItemSnapshot, StateError, WorktreeRecord } from '@better-effect/zf-model';
import type { Claimed } from '@better-effect/zf-claims';
import type { PrepareContext } from './order-build.ts';

export interface MadeTree {
  readonly record: WorktreeRecord;
  readonly baseSha: string;
  readonly behindMain?: number;
  readonly merged?: BaseMerge;
}

interface MadeFacts {
  readonly record: WorktreeRecord;
  readonly baseSha: string;
  readonly behindMain: number | undefined;
  readonly catchUpRefused: string | undefined;
  readonly merged?: BaseMerge;
}

export function mergeFile(merged: BaseMerge): InputFile {
  return {
    name: MERGE_FILE,
    path: `${INPUTS_FOLDER}/${MERGE_FILE}`,
    what: MERGE_WHAT,
    text: mergeNoteText(merged),
  };
}

export function madeTreeOf(
  context: Pick<PrepareContext, 'log'>,
  claimed: Pick<Claimed, 'slot' | 'runId'>,
  made: MadeFacts,
): MadeTree {
  const behind = made.behindMain ?? 0;
  if (made.merged !== undefined) {
    context.log?.event({
      slot: claimed.slot,
      runId: claimed.runId,
      event: 'catch-up-merged',
      detail: {
        path: made.record.path,
        base: made.merged.base,
        state: made.merged.state,
        conflicts: made.merged.conflicts,
      },
    });
  }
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
    ...(made.merged === undefined ? {} : { merged: made.merged }),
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
          root: `${context.mainClone}/${context.worktreesFolder}`,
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
